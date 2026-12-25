import { TRPCError } from "@trpc/server";
import { COOKIE_NAME } from "@shared/const";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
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
  updateTaskSchema,
} from "./taskSchemas";

export const appRouter = router({
  system: systemRouter,
  auth: router({
    me: publicProcedure.query(opts => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return { success: true } as const;
    }),
  }),
  tasks: router({
    list: protectedProcedure.query(({ ctx }) => listTasksForUser(ctx.user.id)),
    create: protectedProcedure
      .input(createTaskSchema)
      .mutation(async ({ ctx, input }) => {
        return createTaskForUser(ctx.user.id, input);
      }),
    update: protectedProcedure
      .input(updateTaskSchema)
      .mutation(async ({ ctx, input }) => {
        const { id, ...fields } = input;
        await updateTaskForUser(ctx.user.id, id, fields);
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
