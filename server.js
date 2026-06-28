import 'dotenv/config';
import express from 'express';
import multer from 'multer';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import OpenAI from 'openai';
import mammoth from 'mammoth';
import pdfParse from 'pdf-parse';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const maxUploadSizeMb = 25;

const app = express();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxUploadSizeMb * 1024 * 1024 }
});

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY || 'missing-key',
  baseURL: process.env.OPENAI_BASE_URL || undefined
});

app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json({ limit: '2mb' }));

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    model: process.env.OPENAI_MODEL || 'deepseek-chat',
    provider: process.env.OPENAI_BASE_URL || 'OpenAI default'
  });
});

app.post('/api/parse', (req, res) => {
  upload.single('file')(req, res, async error => {
    if (error) {
      const message = error.code === 'LIMIT_FILE_SIZE'
        ? `文件太大，请上传 ${maxUploadSizeMb}MB 以内的文件。`
        : '文件上传失败，请重新选择文件。';
      return res.status(400).json({ error: message });
    }

    try {
      if (!req.file) {
        return res.status(400).json({ error: '请先上传文件。' });
      }
      if (!process.env.OPENAI_API_KEY) {
        return res.status(500).json({ error: '服务端缺少 OPENAI_API_KEY。请在部署平台环境变量或本地 .env 中填写 DeepSeek API Key。' });
      }

      const sourceText = await extractText(req.file);
      if (!sourceText.trim()) {
        return res.status(422).json({ error: '没有从文件中提取到文字。若文件是扫描图片 PDF，需要先做 OCR。' });
      }

      const questions = await extractQuestionsWithModel(sourceText, req.file.originalname);
      if (!questions.length) {
        return res.status(422).json({ error: '没有识别到题目。请确认文件中包含题干、答案或解析。' });
      }

      res.json({ questions });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: toUserMessage(error) });
    }
  });
});

async function extractText(file) {
  const ext = path.extname(file.originalname).toLowerCase();
  if (file.mimetype === 'application/pdf' || ext === '.pdf') {
    const result = await pdfParse(file.buffer);
    return result.text || '';
  }

  const wordTypes = new Set([
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/msword'
  ]);
  if (wordTypes.has(file.mimetype) || ['.doc', '.docx'].includes(ext)) {
    const result = await mammoth.extractRawText({ buffer: file.buffer });
    return result.value || '';
  }

  if (file.mimetype.startsWith('text/') || ['.txt', '.md'].includes(ext)) {
    return file.buffer.toString('utf8');
  }

  throw new Error('暂不支持该文件类型。请上传 PDF、Word、TXT 或 Markdown 文件。');
}

async function extractQuestionsWithModel(sourceText, filename) {
  const trimmed = cleanSourceText(sourceText).slice(0, 90000);
  const completion = await openai.chat.completions.create({
    model: process.env.OPENAI_MODEL || 'deepseek-chat',
    temperature: 0.1,
    response_format: { type: 'json_object' },
    messages: [
      {
        role: 'system',
        content: [
          '你是一个严谨的试题整理引擎。',
          '你的任务是从排版混乱的题库文本中识别题目、选项、答案和解析。',
          '必须把数学、物理、化学等公式转换为 LaTeX。普通文本也要保留为可读文本。',
          '只能输出 JSON，不要输出 Markdown 代码块。'
        ].join('\n')
      },
      {
        role: 'user',
        content: buildPrompt(trimmed, filename)
      }
    ]
  });

  const content = completion.choices?.[0]?.message?.content || '{}';
  const parsed = parseModelJson(content);
  if (!Array.isArray(parsed.questions)) {
    throw new Error('大模型没有返回有效的 questions 数组。');
  }

  return parsed.questions
    .map(normalizeQuestion)
    .filter(Boolean);
}

function cleanSourceText(text) {
  return String(text || '')
    .replace(/\r/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim();
}

function parseModelJson(content) {
  const raw = String(content || '').trim();
  try {
    return JSON.parse(raw);
  } catch {
    const match = raw.match(/```(?:json)?\s*([\s\S]*?)```/i) || raw.match(/(\{[\s\S]*\})/);
    if (!match) throw new Error('大模型返回的内容不是有效 JSON。');
    return JSON.parse(match[1]);
  }
}

function buildPrompt(text, filename) {
  return `
文件名：${filename}

请从下面文本中提取试题。文本可能把答案、解析、题干、选项混在一起，也可能编号不统一。

分类规则：
1. 有明确 A/B/C/D 等选项的题目归为 choice。
2. 没有选项、需要填写文字/数字/公式的题目归为 blank。
3. 如果一个题目有多个空，也仍归为 blank。
4. 无法确定答案时 answer 置为空字符串，但仍尽量保留解析。

输出 JSON 格式必须完全符合：
{
  "questions": [
    {
      "id": "q1",
      "type": "choice",
      "stem": "题干，公式使用 LaTeX，例如 $x^2$ 或 $$\\int_0^1 x dx$$",
      "options": [
        { "key": "A", "text": "选项文本，公式用 LaTeX" }
      ],
      "answer": "A",
      "explanation": "解析，公式用 LaTeX"
    },
    {
      "id": "q2",
      "type": "blank",
      "stem": "题干，公式使用 LaTeX",
      "options": [],
      "answer": "参考答案",
      "explanation": "解析，公式用 LaTeX"
    }
  ]
}

要求：
- 不要编造题目；只整理文本里出现的内容。
- 合并被换行切碎的同一道题。
- 选择题 answer 只填写选项字母；多选题用逗号分隔，如 "A,C"。
- 所有 stem、option text、answer、explanation 中出现的公式都要转成 LaTeX。
- 解析为空时 explanation 用空字符串。

原始文本：
${text}
`;
}

function normalizeQuestion(question, index) {
  if (!question || !question.stem) return null;
  const type = question.type === 'choice' ? 'choice' : 'blank';
  const options = Array.isArray(question.options)
    ? question.options
        .map((option, optionIndex) => ({
          key: String(option.key || String.fromCharCode(65 + optionIndex)).trim().toUpperCase(),
          text: String(option.text || '').trim()
        }))
        .filter(option => option.text)
    : [];

  return {
    id: String(question.id || `q${index + 1}`),
    type: type === 'choice' && options.length ? 'choice' : 'blank',
    stem: String(question.stem || '').trim(),
    options,
    answer: normalizeAnswer(question.answer),
    explanation: String(question.explanation || '').trim()
  };
}

function normalizeAnswer(answer) {
  return String(answer || '')
    .replace(/[，、；;]/g, ',')
    .replace(/\s+/g, '')
    .trim();
}

function toUserMessage(error) {
  const message = String(error?.message || '');
  if (message.includes('401') || message.includes('Unauthorized')) {
    return 'DeepSeek API Key 无效或没有权限，请检查 OPENAI_API_KEY。';
  }
  if (message.includes('429')) {
    return 'DeepSeek 请求过于频繁或额度不足，请稍后再试。';
  }
  if (message.includes('timeout') || message.includes('ETIMEDOUT')) {
    return '调用 DeepSeek 超时，请稍后重试。';
  }
  return message || '解析失败，请稍后再试。';
}

const port = Number(process.env.PORT || 3000);
app.listen(port, () => {
  console.log(`AI question practice app is running at http://localhost:${port}`);
});
