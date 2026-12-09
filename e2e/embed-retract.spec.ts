/**
 * Taking back your own comment, from the embed widget.
 *
 * The rule being protected here is narrow and easy to break by accident: a
 * client may remove their own words and nobody else's. Migration 024 keeps
 * customer comments permanent, and retraction is the one exception — so the
 * control must never appear on someone else's comment, and the request must
 * carry the author's name for the server to check.
 *
 * Endpoints are stubbed: this asserts the widget's half of the contract and
 * writes nothing. The server half (ownership, token scope, the row surviving
 * as status 'deleted') is covered by lib/comment-retraction.ts' callers.
 */
import { test, expect, type Page } from '@playwright/test';

const API = process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000';
const HOST_PAGE = `${API}/__retract-host/`;
const KEY = 'playwright-test-website-token';
const ME = 'Takoua';

function comment(id: string, author: string, number: number, x: number) {
  return {
    id, number, author, content: `Comment by ${author}`,
    createdAt: new Date().toISOString(), resolved: false,
    // Near the top of the page so the pin is inside the viewport.
    x, y: 0.8, anchor: null, attachments: [],
  };
}

async function setup(page: Page, opts: { knownAs?: string; fail?: string } = {}) {
  const calls: any[] = [];

  await page.route(`${HOST_PAGE}**`, route =>
    route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: `<!doctype html><meta charset="utf-8"><title>Client site</title>
             <body style="margin:0;height:1200px">
               <h1 id="headline" style="margin:0;padding:20px">A page under review</h1>
               <script src="${API}/embed/v1.js" data-key="${KEY}"></script>
             </body>`,
    }),
  );

  await page.route('**/api/embed/comments**', async route => {
    const req = route.request();
    if (req.method() === 'DELETE') {
      calls.push(req.postDataJSON());
      return route.fulfill({
        status: opts.fail ? 403 : 200,
        contentType: 'application/json',
        body: JSON.stringify(
          opts.fail ? { success: false, error: opts.fail } : { success: true },
        ),
      });
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        canComment: true,
        comments: [comment('mine-1', ME, 3, 12), comment('theirs-1', 'Agency Staff', 4, 42)],
      }),
    });
  });

  // The widget knows who you are from the name you comment under.
  if (opts.knownAs !== undefined) {
    await page.addInitScript(
      name => localStorage.setItem('revision_embed_name', name),
      opts.knownAs,
    );
  }

  await page.goto(HOST_PAGE);
  await page.waitForFunction(
    () => (document.querySelector('[data-revision-embed]')?.shadowRoot?.querySelectorAll('.pin').length ?? 0) >= 2,
    undefined,
    { timeout: 20_000 },
  );
  return calls;
}

const openPin = (page: Page, i: number) =>
  page.evaluate(
    i => (document.querySelector('[data-revision-embed]')!.shadowRoot!.querySelectorAll('.pin')[i] as HTMLElement).click(),
    i,
  );

const card = (page: Page) =>
  page.evaluate(() => {
    const c = document.querySelector('[data-revision-embed]')!.shadowRoot!.querySelector('.card');
    if (!c) return null;
    const err = c.querySelector('.err') as HTMLElement | null;
    return {
      body: c.querySelector('.read')?.textContent ?? '',
      buttons: [...c.querySelectorAll('.row button')].map(b => b.textContent),
      error: err && err.style.display !== 'none' ? err.textContent : null,
    };
  });

const pressRemove = (page: Page) =>
  page.evaluate(() => {
    const sr = document.querySelector('[data-revision-embed]')!.shadowRoot!;
    (sr.querySelector('.card .danger') as HTMLButtonElement).click();
  });

test.describe('embed widget — taking back your own comment', () => {
  test('offers removal on your own comment only', async ({ page }) => {
    await setup(page, { knownAs: ME });

    await openPin(page, 0);
    await expect.poll(async () => (await card(page))?.buttons).toEqual(['Remove', 'Close']);

    await openPin(page, 1);
    // Someone else's comment is not yours to remove.
    await expect.poll(async () => (await card(page))?.buttons).toEqual(['Close']);
  });

  test('offers nothing when the reviewer has no name yet', async ({ page }) => {
    await setup(page); // never commented, so no stored identity
    await openPin(page, 0);
    await expect.poll(async () => (await card(page))?.buttons).toEqual(['Close']);
  });

  test('takes two clicks, then sends the author with the request', async ({ page }) => {
    const calls = await setup(page, { knownAs: ME });
    await openPin(page, 0);
    await expect.poll(async () => (await card(page))?.buttons).toEqual(['Remove', 'Close']);

    // First click only arms it — nothing is sent.
    await pressRemove(page);
    await expect.poll(async () => (await card(page))?.buttons).toEqual(['Tap again to remove', 'Close']);
    expect(calls).toHaveLength(0);

    await pressRemove(page);
    await expect.poll(() => calls.length, { timeout: 10_000 }).toBe(1);
    expect(calls[0]).toMatchObject({ key: KEY, commentId: 'mine-1', userName: ME });

    // The pin goes with it, leaving the other one alone.
    await expect
      .poll(() => page.evaluate(() => document.querySelector('[data-revision-embed]')!.shadowRoot!.querySelectorAll('.pin').length))
      .toBe(1);
  });

  test('keeps the comment and explains itself when the server refuses', async ({ page }) => {
    await setup(page, { knownAs: ME, fail: 'You can only remove a comment you wrote yourself.' });
    await openPin(page, 0);
    await pressRemove(page);
    await pressRemove(page);

    await expect.poll(async () => (await card(page))?.error, { timeout: 10_000 })
      .toContain('only remove a comment you wrote');
    // Both pins still there: a refused removal must not drop anything locally.
    expect(
      await page.evaluate(() => document.querySelector('[data-revision-embed]')!.shadowRoot!.querySelectorAll('.pin').length),
    ).toBe(2);
  });
});
