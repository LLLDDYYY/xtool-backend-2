const fs = require('fs');

const filePath = 'C:/Users/s11190/.openclaw/workspace/xtool-backend-2/admin/index.html';
let content = fs.readFileSync(filePath, 'utf-8');

// Find the section starting from the label
const marker = 'font-size:12px;font-weight:600;color:#6b7280;margin-bottom:8px;text-transform:uppercase;letter-spacing:0.5px;">';
const startMarkerIdx = content.indexOf(marker);
console.log('Marker index:', startMarkerIdx);
if (startMarkerIdx === -1) process.exit(1);

// Back up to find the opening div
const sectionStart = content.lastIndexOf('<div style="margin-top:16px;">', startMarkerIdx);
console.log('Section start:', sectionStart);

// Find the closing </div> that closes the outer margin-top div
// The structure is: <div style="margin-top:16px;"> ... </div>
// We want the </div> that closes THIS div, not an inner one
let depth = 0;
let i = sectionStart;
while (i < content.length) {
  const nextOpen = content.indexOf('<div', i);
  const nextClose = content.indexOf('</div>', i);
  if (nextClose === -1) break;
  if (nextOpen !== -1 && nextOpen < nextClose) {
    depth++;
    i = nextOpen + 4;
  } else {
    if (depth === 0) {
      console.log('Section end:', nextClose + 6);
      console.log('Content [' + sectionStart + ':' + (nextClose + 6) + ']');
      const block = content.substring(sectionStart, nextClose + 6);
      console.log('BLOCK:' + JSON.stringify(block.substring(0, 300)));
      // write to temp file
      fs.writeFileSync('C:/Users/s11190/.openclaw/workspace/admin_block.txt', block, 'utf-8');
      console.log('Written block to temp file, length:', block.length);
      break;
    }
    depth--;
    i = nextClose + 6;
  }
}