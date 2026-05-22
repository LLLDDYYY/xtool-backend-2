const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const https = require('https');
const router = express.Router();

// MiniMax API Key
const MINIMAX_API_KEY = 'sk-cp-xiqeucY7BBVw8eFqaevgoqOut7IRXg4O64xev9UxstZCMDmR9YH4s3KpJrZzvY48N_66mmwwqJDN-WzXS9kjK3_0fGMtaScz8R3ZGyL0TS3wxXmwT0yry54';

// 文件上传配置
const uploadDir = path.join(__dirname, '../public/uploads/ai_recognize');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const uniqueName = `${Date.now()}-${Math.random().toString(36).substr(2, 9)}${path.extname(file.originalname)}`;
    cb(null, uniqueName);
  }
});

const upload = multer({ storage, limits: { fileSize: 10 * 1024 * 1024 } });

// 结果缓存
const resultCache = new Map();

// 调用 MiniMax M2.7 识别材质
function callMinimax(imageBuffer, mimeType) {
  return new Promise((resolve, reject) => {
    const b64 = imageBuffer.toString('base64');
    const body = JSON.stringify({
      model: 'MiniMax-M2.7',
      max_tokens: 800,
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: mimeType, data: b64 } },
          { type: 'text', text: '木材 or 金属 or 亚克力 or 玻璃 or 皮革 or 布料 or 纸张 or 陶瓷? answer with one word only.' }
        ]
      }]
    });

    const req = https.request({
      hostname: 'api.minimaxi.com',
      port: 443,
      path: '/anthropic/v1/messages',
      method: 'POST',
      headers: {
        'X-Api-Key': MINIMAX_API_KEY,
        'Content-Type': 'application/json',
        'anthropic-version': '2023-06-01',
        'Content-Length': Buffer.byteLength(body)
      }
    }, (res) => {
      let d = '';
      res.on('data', c => d += c);
      res.on('end', () => {
        rawResponse = d.substring(0, 500);
        console.log('[AI recognize] MiniMax response length:', d.length, 'status implicit');
        try {
          const json = JSON.parse(d);
          if (json.type === 'error') {
            return reject(new Error(json.error && json.error.message || 'API error'));
          }
          // Extract text from ALL content blocks for debugging
          console.log('[AI recognize] content blocks:', json.content ? json.content.length : 0);
          if (json.content) {
            json.content.forEach((block, i) => {
              console.log(`[AI recognize] block[${i}] type: ${block.type}, text preview: ${(block.text || '').substring(0, 100)}`);
            });
          }
          // Extract text - first non-thinking block with actual text
          let text = '';
          if (Array.isArray(json.content)) {
            for (const block of json.content) {
              if (block.type === 'text' && block.text && block.text.trim()) {
                text = block.text.trim();
                break;
              }
            }
          }
          console.log('[AI recognize] extracted text:', text.substring(0, 200));
          resolve(text);
        } catch (e) {
          reject(new Error('Failed to parse: ' + d.substring(0, 200)));
        }
      });
    });

    req.on('error', reject);
    req.setTimeout(60000, () => { req.destroy(); reject(new Error('timeout')); });
    req.write(body, () => {
      console.log('[AI recognize] request sent, waiting for response...');
      req.end();
    });
  });
}

// POST /api/ai/recognize
router.post('/recognize', upload.single('image'), async (req, res) => {
  console.log('[AI recognize] file:', req.file ? req.file.originalname : 'NONE', 'size:', req.file ? req.file.size : 'NONE');
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, error: '没有上传图片' });
    }

    const imagePath = req.file.path;
    const mimeType = req.file.mimetype || 'image/jpeg';
    const imageBuffer = fs.readFileSync(imagePath);
    const taskId = req.file.filename.split('.')[0];

    console.log('[AI recognize] calling MiniMax...');
    const material = await callMinimax(imageBuffer, mimeType);
    console.log('[AI recognize] raw result:', JSON.stringify(material).substring(0, 200));

    // Clean up - strip tags and trim
    let clean = material.replace(/<[^>]+>/g, '').trim();
    // Strict validation: must be one of the 8 known materials
    const validMaterials = ['木材', '金属', '亚克力', '玻璃', '皮革', '布料', '纸张', '陶瓷'];
    if (!clean || !validMaterials.includes(clean)) {
      clean = '未知';
    }

    console.log('[AI recognize] final material:', clean);
    resultCache.set(taskId, { material: clean, timestamp: Date.now() });
    fs.unlink(imagePath, () => {});

    res.json({ success: true, material: clean });
  } catch (error) {
    console.error('[AI recognize] error:', error.message);
    res.status(500).json({ success: false, error: 'AI识别失败', detail: error.message });
  }
});

// GET /api/ai/recognize/result/:taskId
router.get('/recognize/result/:taskId', (req, res) => {
  const result = resultCache.get(req.params.taskId);
  if (result) {
    if (Date.now() - result.timestamp > 5 * 60 * 1000) {
      resultCache.delete(req.params.taskId);
      return res.json({ success: false, error: '结果已过期' });
    }
    res.json({ success: true, material: result.material });
  } else {
    res.json({ success: false, error: '没有找到对应的识别结果' });
  }
});

module.exports = router;