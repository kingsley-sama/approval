/**
 * Comment composer toolbar — run as admin.
 *
 * Covers the two controls that shipped broken because the existing suite only
 * ever asserted that toolbar buttons *exist*:
 *
 *  - The emoji picker. Every picker in the app sits inside
 *    `<PopoverTrigger asChild><IconTooltip><button/></IconTooltip>`, and
 *    IconTooltip used to drop the props Radix clones onto it — so the trigger
 *    was inert and the popover could never open. A presence assertion passes
 *    against that bug; opening the picker and inserting a character does not.
 *
 *  - The edit affordance on a saved comment. It used to be `opacity-0` until
 *    the comment was hovered, which left it unreachable on touch and invisible
 *    to keyboard users. Note that Playwright's `toBeVisible()` treats an
 *    `opacity: 0` element as visible, so this has to assert the computed
 *    opacity to mean anything.
 */
import { test, expect } from '@playwright/test';
import { openCommentModal, placeComment } from './fixtures/annotate';

const TEST_PROJECT_ID = '6bb4acd7-6437-490e-b260-1b1d9c2ca0b7';
const PROJECT_URL = `/projects/${TEST_PROJECT_ID}?name=Playwright+Test+Project`;

const POPOVER = '[data-slot="popover-content"]';

async function openProject(page: any) {
  await page.goto(PROJECT_URL);
  await expect(page).toHaveURL(new RegExp(TEST_PROJECT_ID), { timeout: 15_000 });
}

test.describe('Comment composer — emoji picker', () => {
  // These three never submit, so they add nothing to the fixture project.
  test('picker is offered before anything has been typed', async ({ page }) => {
    await openProject(page);
    await openCommentModal(page, { x: 0.3, y: 0.3 });

    await expect(page.getByRole('button', { name: 'Add emoji' })).toBeVisible({ timeout: 5_000 });
  });

  test('clicking the trigger actually opens the picker', async ({ page }) => {
    await openProject(page);
    await openCommentModal(page, { x: 0.3, y: 0.3 });

    await page.getByRole('button', { name: 'Add emoji' }).click();
    await expect(page.locator(POPOVER)).toBeVisible({ timeout: 5_000 });
  });

  test('chosen emoji lands in the box, at the caret', async ({ page }) => {
    await openProject(page);
    const textarea = await openCommentModal(page, { x: 0.3, y: 0.3 });

    await textarea.fill('ab');
    // Put the caret between the two characters.
    await textarea.press('ArrowLeft');

    await page.getByRole('button', { name: 'Add emoji' }).click();
    const picker = page.locator(POPOVER);
    await expect(picker).toBeVisible({ timeout: 5_000 });

    const emoji = await picker.getByRole('button').first().innerText();
    await picker.getByRole('button').first().click();

    await expect(textarea).toHaveValue(`a${emoji.trim()}b`, { timeout: 5_000 });
  });
});

test.describe('Saved comment — edit affordance', () => {
  test('edit button is reachable without hovering the comment', async ({ page }) => {
    await openProject(page);
    const unique = `Edit affordance ${Date.now()}`;
    await placeComment(page, unique, { x: 0.7, y: 0.4 });

    // Open the thread from the sidebar.
    await page.getByText(unique).first().click();

    const edit = page.getByRole('button', { name: 'Edit comment' }).first();
    await expect(edit).toBeVisible({ timeout: 8_000 });
    // The assertion that matters: not hover-gated.
    await expect(edit).toHaveCSS('opacity', '1');
  });
});
