import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createTransport: vi.fn(),
  sendMail: vi.fn(),
}));

vi.mock("nodemailer", () => ({
  default: { createTransport: mocks.createTransport },
}));

vi.mock("../src/config.js", () => ({
  config: {
    SMTP_HOST: "smtp.example.test",
    SMTP_PORT: 587,
    SMTP_USER: "sender@example.test",
    SMTP_PASSWORD: "test-app-password",
    MAIL_FROM: "sender@example.test",
    APP_RESET_URL: "https://api.example.test/reset-password",
  },
}));

const { sendPasswordResetEmail } = await import("../src/services/mail.js");

describe("password reset mail", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.createTransport.mockReturnValue({ sendMail: mocks.sendMail });
    mocks.sendMail.mockResolvedValue({});
  });

  it("places the reset token in the URL fragment instead of the logged request URL", async () => {
    await expect(
      sendPasswordResetEmail("owner@example.test", "one-time-secret"),
    ).resolves.toBe(true);

    expect(mocks.sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        text: expect.stringContaining(
          "https://api.example.test/reset-password#token=one-time-secret",
        ),
      }),
    );
  });
});
