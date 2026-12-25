import { revokeUserSessions } from "./db";
import { COOKIE_NAME } from "@shared/const";
import { getSessionCookieOptions } from "./_core/cookies";
import { protectedProcedure, publicProcedure, router } from "./_core/trpc";
import {
  createTaskForUser,
  deleteTaskForUser,
  listTasksForUser,
  updateTaskForUser,
} from "./tasks";
import {
  createTaskSchema,
  deleteTaskSchema,
  listTasksSchema,
  updateTaskSchema,
} from "./taskSchemas";

export const appRouter = router({
  auth: router({
    // Never hand the raw user row to the client: it carries passwordHash and
    // sessionVersion, which have no business leaving the server.
    me: publicProcedure.query(opts => {
      const user = opts.ctx.user;
      if (!user) return null;
      return {
        id: user.id,
        openId: user.openId,
        name: user.name,
        email: user.email,
        loginMethod: user.loginMethod,
        teamRole: user.teamRole,
        role: user.role,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
        lastSignedIn: user.lastSignedIn,
      };
    }),
    logout: publicProcedure.mutation(async ({ ctx }) => {
      // Revoke server-side first: bumping sessionVersion invalidates every
      // token minted so far, not just the cookie this browser presents.
      if (ctx.user && !ctx.user.isCron) {
        try {
          await revokeUserSessions(ctx.user.openId);
        } catch {
          // Cookie is still cleared below; a DB failure must not trap the
          // user in a session they asked to end.
        }
      }
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return { success: true } as const;
    }),
  }),
  tasks: router({
    list: protectedProcedure
      .input(listTasksSchema)
      .query(({ ctx, input }) => listTasksForUser(ctx.user.id, input ?? {})),
    create: protectedProcedure
      .input(createTaskSchema)
      .mutation(async ({ ctx, input }) => {
        return createTaskForUser(ctx.user.id, input);
      }),
    update: protectedProcedure
      .input(updateTaskSchema)
      .mutation(async ({ ctx, input }) => {
        const { id, expectedVersion, ...fields } = input;
        await updateTaskForUser(ctx.user.id, id, expectedVersion, fields);
        return { success: true } as const;
      }),
    delete: protectedProcedure
      .input(deleteTaskSchema)
      .mutation(async ({ ctx, input }) => {
        await deleteTaskForUser(ctx.user.id, input.id);
        return { success: true } as const;
      }),
  }),
});

export type AppRouter = typeof appRouter;
