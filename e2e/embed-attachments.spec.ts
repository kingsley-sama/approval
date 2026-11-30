/**
 * Attachments in the embed widget — the script a client drops on their own site.
 *
 * The host page is a stand-in for the client's site, served by request
 * interception on the app's own origin and carrying the embed tag exactly as a
 * client would install it.
 *
 * Same-origin rather than cross-origin on purpose: Chrome's local network
 * access policy refuses a cross-origin subresource fetched from localhost, so
 * a cross-origin host page never loads the widget at all under a headless run.
 * Nothing here therefore proves the CORS headers — those are the server's
 * side of the contract and belong to an API-level test.
 *
 * Both API endpoints are stubbed. Uploads through the embed are tagged
 * customer-authored and are permanent by database trigger (migration 018), so
 * a test that really uploaded would leave undeletable rows behind on every
 * run. Stubbing keeps this repeatable and writes nothing — what it asserts is
 * the widget's half of the contract: the call sequence, the payloads, and what
 * the reviewer sees.
 */
import { test, expect, type Page } from '@playwright/test';

const API = process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000';
const HOST_PAGE = `${API}/__embed-host/`;
const KEY = 'playwright-test-website-token';
const UPLOAD_URL = 'https://storage.test.invalid/upload/signed-target';

/** A 1x1 PNG, so an image attachment is a real decodable image. */
const PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

interface Recorded {
  sign: any[];
  register: any[];
  puts: number;
  created: any[];
}

/**
 * Serves the host page, the widget, and stubbed endpoints.
 * `comments` is what GET returns, i.e. what already exists on the page.
 */
async function setupEmbed(page: Page, comments: any[]): Promise<Recorded> {
  const rec: Recorded = { sign: [], register: [], puts: 0, created: [] };

  // Installed exactly the way a client installs it: one tag carrying the key.
  await page.route(`${HOST_PAGE}**`, route =>
    route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: `<!doctype html><meta charset="utf-8"><title>Client site</title>
             <body style="margin:0;height:2000px">
               <h1 id="headline" style="margin:0;padding:20px">A page under review</h1>
               <script src="${API}/embed/v1.js" data-key="${KEY}"></script>
             </body>`,
    }),
  );

  await page.route('**/api/embed/comments**', async route => {
    const req = route.request();
    if (req.method() === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'Access-Control-Allow-Origin': '*' },
        body: JSON.stringify({ success: true, canComment: true, comments }),
      });
    }
    const body = req.postDataJSON();
    rec.created.push(body);
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify({
        success: true,
        comment: {
          id: 'created-1', number: 99, content: body.content, author: body.userName,
          createdAt: new Date().toISOString(), resolved: false,
          x: body.xPosition, y: body.yPosition, anchor: body.anchor ?? null, attachments: [],
        },
      }),
    });
  });

  await page.route('**/api/embed/attachment', async route => {
    const body = route.request().postDataJSON();
    if (body.step === 'sign') {
      rec.sign.push(body);
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'Access-Control-Allow-Origin': '*' },
        body: JSON.stringify({ success: true, signedUrl: UPLOAD_URL, storagePath: `attachments/p/${body.fileName}` }),
      });
    }
    rec.register.push(body);
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify({
        success: true,
        attachment: {
          id: `att-${rec.register.length}`, name: body.originalFilename,
          mimeType: body.mimeType, sizeBytes: body.fileSizeBytes,
          url: `data:image/png;base64,${PNG_B64}`,
        },
      }),
    });
  });

  // The presigned PUT goes straight to storage, bypassing our server.
  await page.route(UPLOAD_URL, route => {
    rec.puts += 1;
    return route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*' }, body: '' });
  });

  await page.goto(HOST_PAGE);
  // The widget mounts into a shadow root once its first fetch resolves.
  await page.waitForFunction(
    () => !!document.querySelector('[data-revision-embed]')?.shadowRoot?.querySelector('.fab'),
    undefined,
    { timeout: 20_000 },
  );
  return rec;
}

/** Opens the composer by entering comment mode and clicking the headline. */
async function openComposer(page: Page) {
  await page.evaluate(() => {
    const sr = document.querySelector('[data-revision-embed]')!.shadowRoot!;
    (sr.querySelector('.fab') as HTMLButtonElement).click();
  });
  await page.locator('#headline').click({ position: { x: 30, y: 10 } });
  await page.waitForFunction(
    () => !!document.querySelector('[data-revision-embed]')?.shadowRoot?.querySelector('.card .attach'),
    undefined,
    { timeout: 10_000 },
  );
}

/** Puts files on the composer's hidden input, as a real picker would. */
async function pickFiles(page: Page, files: { name: string; mime: string; bytes: number }[]) {
  await page.evaluate(specs => {
    const sr = document.querySelector('[data-revision-embed]')!.shadowRoot!;
    const input = sr.querySelector('.card input[type=file]') as HTMLInputElement;
    const dt = new DataTransfer();
    for (const s of specs) dt.items.add(new File([new Uint8Array(s.bytes)], s.name, { type: s.mime }));
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, files);
}

const readCard = (page: Page) =>
  page.evaluate(() => {
    const card = document.querySelector('[data-revision-embed]')!.shadowRoot!.querySelector('.card');
    if (!card) return null;
    const err = card.querySelector('.err') as HTMLElement | null;
    return {
      chips: [...card.querySelectorAll('.chip .nm')].map(n => n.textContent),
      error: err && err.style.display !== 'none' ? err.textContent : null,
      attachments: [...card.querySelectorAll('.att')].map(a => a.textContent?.trim() || '[image]'),
      thumbnails: card.querySelectorAll('.shot').length,
    };
  });

test.describe('embed widget — attaching files', () => {
  test('offers an attach control on the composer', async ({ page }) => {
    await setupEmbed(page, []);
    await openComposer(page);

    const accept = await page.evaluate(() => {
      const sr = document.querySelector('[data-revision-embed]')!.shadowRoot!;
      const input = sr.querySelector('.card input[type=file]') as HTMLInputElement;
      return { accept: input.accept, multiple: input.multiple };
    });
    expect(accept.multiple).toBe(true);
    // Mirrors lib/attachment-types, which the script is generated from.
    expect(accept.accept).toContain('image/png');
    expect(accept.accept).toContain('application/pdf');
    expect(accept.accept).toContain('.docx');
  });

  test('accepts a permitted file and lets it be removed again', async ({ page }) => {
    await setupEmbed(page, []);
    await openComposer(page);

    await pickFiles(page, [{ name: 'screenshot.png', mime: 'image/png', bytes: 2048 }]);
    await expect.poll(async () => (await readCard(page))!.chips).toEqual(['screenshot.png']);

    await page.evaluate(() => {
      const sr = document.querySelector('[data-revision-embed]')!.shadowRoot!;
      (sr.querySelector('.card .chip .rm') as HTMLButtonElement).click();
    });
    await expect.poll(async () => (await readCard(page))!.chips).toEqual([]);
  });

  test('refuses a file type the API would reject, and says why', async ({ page }) => {
    await setupEmbed(page, []);
    await openComposer(page);

    await pickFiles(page, [
      { name: 'fine.png', mime: 'image/png', bytes: 128 },
      { name: 'installer.exe', mime: 'application/x-msdownload', bytes: 128 },
    ]);

    const card = await expect
      .poll(async () => (await readCard(page))!.error, { timeout: 5_000 })
      .not.toBeNull()
      .then(() => readCard(page));

    expect(card!.error).toContain('installer.exe');
    // The acceptable one is still queued; only the bad file is dropped.
    expect(card!.chips).toEqual(['fine.png']);
  });

  test('uploads via sign → PUT → register, scoped to the new comment', async ({ page }) => {
    const rec = await setupEmbed(page, []);
    await openComposer(page);

    await page.evaluate(() => {
      const sr = document.querySelector('[data-revision-embed]')!.shadowRoot!;
      const card = sr.querySelector('.card')!;
      (card.querySelector('input') as HTMLInputElement).value = 'Takoua';
      (card.querySelector('textarea') as HTMLTextAreaElement).value = 'Use this logo instead.';
    });
    await pickFiles(page, [{ name: 'logo.png', mime: 'image/png', bytes: 4096 }]);
    await expect.poll(async () => (await readCard(page))!.chips).toEqual(['logo.png']);

    await page.evaluate(() => {
      const sr = document.querySelector('[data-revision-embed]')!.shadowRoot!;
      (sr.querySelector('.card .save') as HTMLButtonElement).click();
    });

    await expect.poll(() => rec.register.length, { timeout: 15_000 }).toBe(1);

    // The comment is created first; the file is attached to that id.
    expect(rec.created).toHaveLength(1);
    expect(rec.created[0]).toMatchObject({ key: KEY, userName: 'Takoua', content: 'Use this logo instead.' });

    expect(rec.sign).toHaveLength(1);
    expect(rec.sign[0]).toMatchObject({
      step: 'sign', key: KEY, commentId: 'created-1', userName: 'Takoua',
      fileName: 'logo.png', mimeType: 'image/png', fileSizeBytes: 4096,
    });

    expect(rec.puts).toBe(1); // bytes went straight to storage
    expect(rec.register[0]).toMatchObject({
      step: 'register', key: KEY, commentId: 'created-1', userName: 'Takoua',
      originalFilename: 'logo.png', mimeType: 'image/png', fileSizeBytes: 4096,
    });
  });

  test('a comment that already has files shows them to the reviewer', async ({ page }) => {
    await setupEmbed(page, [
      {
        id: 'c1', number: 7, content: 'Please use the attached logo.', author: 'Takoua',
        createdAt: new Date().toISOString(), resolved: false,
        // Near the top of the page so the pin is inside the viewport.
        x: 15, y: 0.5, anchor: null,
        attachments: [
          { id: 'a1', name: 'new-logo.png', mimeType: 'image/png', sizeBytes: 20480, url: `data:image/png;base64,${PNG_B64}` },
          { id: 'a2', name: 'brand.pdf', mimeType: 'application/pdf', sizeBytes: 1572864, url: 'https://files.test.invalid/brand.pdf' },
        ],
      },
    ]);

    await page.waitForFunction(
      () => !!document.querySelector('[data-revision-embed]')?.shadowRoot?.querySelector('.pin'),
      undefined,
      { timeout: 10_000 },
    );
    await page.evaluate(() => {
      const sr = document.querySelector('[data-revision-embed]')!.shadowRoot!;
      (sr.querySelector('.pin') as HTMLElement).click();
    });

    const card = await expect
      .poll(async () => (await readCard(page))?.attachments.length, { timeout: 10_000 })
      .toBe(2)
      .then(() => readCard(page));

    // Images inline, anything else as a labelled link carrying its size.
    expect(card!.thumbnails).toBe(1);
    expect(card!.attachments.join(' ')).toContain('brand.pdf');
    expect(card!.attachments.join(' ')).toContain('1.5 MB');
  });
});
