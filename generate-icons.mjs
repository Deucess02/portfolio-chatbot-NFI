// Run with: node generate-icons.mjs
// Requires: npm install canvas (or sharp)
// This creates simple building emoji icons for the PWA

import { createCanvas } from 'canvas';
import { writeFileSync } from 'fs';

function createIcon(size) {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext('2d');

  // Background
  ctx.fillStyle = '#1e3a5f';
  ctx.beginPath();
  ctx.roundRect(0, 0, size, size, size * 0.18);
  ctx.fill();

  // Building icon (simplified)
  const pad = size * 0.2;
  const w = size - pad * 2;
  const h = size - pad * 1.8;
  const x = pad;
  const y = pad * 0.9;

  ctx.fillStyle = 'white';
  // Main building body
  ctx.fillRect(x, y + h * 0.25, w, h * 0.75);
  // Roof triangle
  ctx.beginPath();
  ctx.moveTo(x - w * 0.05, y + h * 0.28);
  ctx.lineTo(x + w / 2, y);
  ctx.lineTo(x + w + w * 0.05, y + h * 0.28);
  ctx.fill();

  // Windows (4 small squares)
  ctx.fillStyle = '#1e3a5f';
  const winW = w * 0.18;
  const winH = h * 0.18;
  const gap = w * 0.12;
  const rowY = y + h * 0.42;
  for (let i = 0; i < 3; i++) {
    ctx.fillRect(x + gap + i * (winW + gap), rowY, winW, winH);
    ctx.fillRect(x + gap + i * (winW + gap), rowY + winH + h * 0.1, winW, winH);
  }

  // Door
  ctx.fillStyle = '#1e3a5f';
  const doorW = w * 0.22;
  const doorH = h * 0.3;
  ctx.fillRect(x + w / 2 - doorW / 2, y + h - doorH, doorW, doorH);

  return canvas.toBuffer('image/png');
}

writeFileSync('public/icon-192.png', createIcon(192));
writeFileSync('public/icon-512.png', createIcon(512));
console.log('Icons generated!');
