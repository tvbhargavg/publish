import { expect, test } from "@playwright/test";

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? "admin@example.com";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? "Admin-local-pass-123";

test.describe("Publish Portal E2E", () => {
  test("unauthenticated pages redirect to login", async ({ page }) => {
    for (const path of [
      "/dashboard",
      "/history",
      "/tokens",
      "/reservations",
      "/install",
      "/profile",
      "/admin",
      "/admin/tunnels",
      "/admin/audit",
    ]) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/login$/);
    }
  });

  test("stale session cookie clears and redirects to login without looping", async ({
    page,
    context,
  }) => {
    await context.addCookies([
      {
        name: "publish_session",
        value: "stale-invalid-token.bad-sig",
        domain: "127.0.0.1",
        path: "/",
      },
    ]);
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  });

  test("login, tokens, reservations, install, profile, admin, and logout flow", async ({
    page,
  }) => {
    const iconRes = await page.request.get("/icon.svg");
    expect(iconRes.status()).toBe(200);
    expect(iconRes.headers()["content-type"]).toContain("image/svg+xml");

    await page.goto("/login");
    await expect(page.getByRole("link", { name: "Publish" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();

    // Bad credentials
    await page.getByLabel("Email").fill(ADMIN_EMAIL);
    await page.getByLabel("Password", { exact: true }).fill("wrong-password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("Invalid credentials.")).toBeVisible();

    // Valid login
    await page.getByLabel("Password", { exact: true }).fill(ADMIN_PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole("heading", { name: "Tunnels" })).toBeVisible();
    await expect(page.getByText("Quick start")).toBeVisible();

    // Tokens: custom themed dropdown filter, create, view one-time token modal, revoke
    await page.getByRole("link", { name: "Tokens" }).first().click();
    await expect(page).toHaveURL(/\/tokens$/);
    await page.getByRole("combobox", { name: "Status" }).click();
    await page.getByRole("option", { name: "Active" }).click();
    await page.getByRole("combobox", { name: "Status" }).click();
    await page.getByRole("option", { name: "All tokens" }).click();
    await page.getByRole("button", { name: "New token" }).click();
    await page.getByRole("dialog").getByLabel("Name").fill("e2e-laptop");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Create token" })
      .click();
    await expect(page.getByText("Your new token")).toBeVisible();
    await page.getByRole("button", { name: "Done" }).click();
    await expect(page.getByText("e2e-laptop")).toBeVisible();

    await page.getByRole("button", { name: "Revoke" }).first().click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Revoke" })
      .click();
    await expect(page.getByText("e2e-laptop")).toHaveCount(0);

    // Subdomains: reserve and release
    await page.getByRole("link", { name: "Subdomains" }).first().click();
    await expect(page).toHaveURL(/\/reservations$/);
    await page.getByRole("button", { name: "Reserve" }).click();
    await page.getByRole("dialog").getByLabel("Subdomain").fill("e2e-demo");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Reserve" })
      .click();
    await expect(page.getByText("e2e-demo.localhost")).toBeVisible();

    await page.getByRole("button", { name: "Release" }).first().click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Release" })
      .click();
    await expect(page.getByText("e2e-demo.localhost")).toHaveCount(0);

    // Install CLI page: instructions + download without stuck top-loader
    await page.getByRole("link", { name: "Install CLI" }).first().click();
    await expect(page).toHaveURL(/\/install$/);
    await expect(
      page.getByRole("heading", { name: "Install the CLI" }),
    ).toBeVisible();
    await expect(
      page.getByText("chmod +x ~/Downloads/publish-*"),
    ).toBeVisible();
    await expect(page.getByText("publish config server")).toBeVisible();
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download" }).first().click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toContain("publish-");
    await expect(page.locator("#nprogress")).toHaveCount(0);

    // History page
    await page.getByRole("link", { name: "History" }).first().click();
    await expect(page).toHaveURL(/\/history$/);
    await expect(
      page.getByRole("heading", { name: "Tunnel history" }),
    ).toBeVisible();

    // Profile: email disabled + Theme switching
    await page.getByRole("link", { name: "Profile" }).first().click();
    await expect(page).toHaveURL(/\/profile$/);
    await expect(page.getByLabel("Email")).toBeDisabled();
    await expect(
      page.getByText("Email address cannot be changed."),
    ).toBeVisible();
    await page.getByRole("button", { name: "Dark" }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.getByRole("button", { name: "System" }).click();

    // Admin Users, Tunnels, Audit (no action filter, no vertical scroll on tabs)
    await page.getByRole("link", { name: "Admin" }).first().click();
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByText(ADMIN_EMAIL)).toBeVisible();

    await page
      .getByRole("link", { name: "Tunnels", exact: true })
      .nth(1)
      .click();
    await expect(page).toHaveURL(/\/admin\/tunnels$/);

    await page.getByRole("link", { name: "Audit log" }).click();
    await expect(page).toHaveURL(/\/admin\/audit$/);
    await expect(page.getByRole("combobox", { name: "Action" })).toHaveCount(0);
    await expect(
      page.getByRole("cell", { name: "auth.web_login" }).first(),
    ).toBeVisible();

    // Responsive mobile viewport check
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Menu" }).click();
    await expect(
      page.getByRole("navigation", { name: "Mobile" }),
    ).toBeVisible();

    // Logout
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login$/);
  });
});
