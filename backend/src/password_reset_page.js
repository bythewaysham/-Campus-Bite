export const passwordResetPageHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="referrer" content="no-referrer">
    <title>Reset your CampusBite password</title>
    <style>
      :root { color-scheme: light; font-family: system-ui, sans-serif; color: #20251f; background: #f8f7f1; }
      body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px; box-sizing: border-box; }
      main { width: min(100%, 420px); padding: 28px; border-radius: 20px; background: white; box-shadow: 0 8px 32px #20251f18; }
      h1 { margin-top: 0; font-size: 24px; }
      p { line-height: 1.5; color: #62685f; }
      label { display: block; margin: 18px 0 7px; font-weight: 600; }
      input { box-sizing: border-box; width: 100%; padding: 12px; border: 1px solid #d9ded6; border-radius: 10px; font: inherit; }
      button { width: 100%; margin-top: 22px; padding: 13px; border: 0; border-radius: 10px; background: #215c3b; color: white; font: inherit; font-weight: 700; cursor: pointer; }
      button:disabled { opacity: .6; cursor: wait; }
      #message { min-height: 24px; }
    </style>
  </head>
  <body>
    <main>
      <h1>Reset your password</h1>
      <p>Choose a new password with at least 8 characters. This reset link can only be used once.</p>
      <form id="reset-form">
        <label for="password">New password</label>
        <input id="password" type="password" minlength="8" maxlength="72" autocomplete="new-password" required>
        <label for="confirm-password">Confirm new password</label>
        <input id="confirm-password" type="password" minlength="8" maxlength="72" autocomplete="new-password" required>
        <button id="submit" type="submit">Update password</button>
      </form>
      <p id="message" role="status" aria-live="polite"></p>
    </main>
    <script>
      const form = document.getElementById("reset-form");
      const message = document.getElementById("message");
      const button = document.getElementById("submit");
      const token = new URLSearchParams(location.hash.slice(1)).get("token");
      history.replaceState(null, "", location.pathname);
      if (!token) {
        form.hidden = true;
        message.textContent = "This reset link is missing or invalid. Request a new one.";
      }
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const password = document.getElementById("password").value;
        const confirmPassword = document.getElementById("confirm-password").value;
        if (password.length < 8 || password.length > 72) {
          message.textContent = "Use a password between 8 and 72 characters.";
          return;
        }
        if (password !== confirmPassword) {
          message.textContent = "The passwords do not match.";
          return;
        }
        button.disabled = true;
        message.textContent = "Updating password...";
        try {
          const response = await fetch("/api/v1/auth/reset-password", {
            method: "POST",
            headers: { "Content-Type": "application/json", "Accept": "application/json" },
            body: JSON.stringify({ token, password })
          });
          const result = await response.json();
          if (!response.ok) {
            throw new Error(result.error?.message || "Could not reset the password.");
          }
          form.hidden = true;
          message.textContent = "Password updated. Return to the CampusBite Seller app and sign in.";
        } catch (error) {
          message.textContent = error.message || "Could not reach CampusBite. Please try again.";
          button.disabled = false;
        }
      });
    </script>
  </body>
</html>`;
