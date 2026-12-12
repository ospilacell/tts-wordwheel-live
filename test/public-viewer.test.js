import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('public dashboard exposes the TikTok LIVE room without requiring admin authentication', async () => {
  const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');

  assert.match(html, /https:\/\/www\.tiktok\.com\/@sangmantan90an\/live/);
  assert.match(html, /Tonton LIVE @sangmantan90an di TikTok/);
  assert.match(html, /<main>/);
  assert.match(html, /socket\.io\/socket\.io\.js/);
});

test('admin credentials remain a separate control from the public viewer link', async () => {
  const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');

  const viewerLink = html.indexOf('Tonton LIVE @sangmantan90an di TikTok');
  const adminControls = html.indexOf('adminToken');
  assert.notEqual(viewerLink, -1);
  assert.notEqual(adminControls, -1);
  assert.ok(viewerLink < adminControls, 'public viewer link should be available before admin controls');
});
