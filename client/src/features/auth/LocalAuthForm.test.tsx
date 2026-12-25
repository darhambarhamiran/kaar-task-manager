import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocalAuthForm } from "./LocalAuthForm";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("LocalAuthForm", () => {
  it("forgot-password mode asks only for email and shows the generic notice", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        ok: true,
        message: "اگر حسابی با این ایمیل باشد، پیوند بازیابی برایش فرستاده شد.",
      }),
    }));
    vi.stubGlobal("fetch", fetchMock);

    render(<LocalAuthForm />);
    fireEvent.click(screen.getByText("گذرواژه‌ام را فراموش کرده‌ام"));

    // No password field in forgot mode.
    expect(screen.queryByLabelText("گذرواژه")).toBeNull();

    fireEvent.change(screen.getByLabelText("ایمیل"), {
      target: { value: "rooya@example.com" },
    });
    fireEvent.click(screen.getByText("فرستادن پیوند بازیابی"));

    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toContain("پیوند بازیابی")
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/auth/forgot-password",
      expect.objectContaining({ method: "POST" })
    );
  });
});
