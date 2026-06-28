const uploadForm = document.querySelector('#uploadForm');
const fileInput = document.querySelector('#fileInput');
const fileName = document.querySelector('#fileName');
const parseButton = document.querySelector('#parseButton');
const resetButton = document.querySelector('#resetButton');
const statusBox = document.querySelector('#status');
const summary = document.querySelector('#summary');
const tabs = document.querySelector('#tabs');
const questionList = document.querySelector('#questionList');
const template = document.querySelector('#questionTemplate');

let questions = [];
let activeFilter = 'all';

fileInput.addEventListener('change', () => {
  const file = fileInput.files[0];
  fileName.textContent = file ? `${file.name} (${formatSize(file.size)})` : '选择文件';
});

uploadForm.addEventListener('submit', async event => {
  event.preventDefault();
  const file = fileInput.files[0];
  if (!file) {
    setStatus('请先选择一个文件。', true);
    return;
  }

  const formData = new FormData();
  formData.append('file', file);
  parseButton.disabled = true;
  parseButton.textContent = '识别中...';
  setStatus('正在上传文件，并调用大模型识别题目、答案和解析。');

  try {
    const response = await fetch('/api/parse', {
      method: 'POST',
      body: formData
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || '解析失败。');

    questions = data.questions.map((question, index) => ({
      ...question,
      localIndex: index + 1,
      selected: [],
      blankText: '',
      submitted: false
    }));

    activeFilter = 'all';
    setActiveTab();
    render();
    resetButton.hidden = false;
    setStatus(`已生成 ${questions.length} 道题，可以开始答题。`);
  } catch (error) {
    setStatus(error.message, true);
  } finally {
    parseButton.disabled = false;
    parseButton.textContent = '生成题目';
  }
});

resetButton.addEventListener('click', () => {
  questions = questions.map(question => ({
    ...question,
    selected: [],
    blankText: '',
    submitted: false
  }));
  activeFilter = 'all';
  setActiveTab();
  render();
  setStatus('已重置答题状态。');
});

tabs.addEventListener('click', event => {
  const button = event.target.closest('.tab');
  if (!button) return;
  activeFilter = button.dataset.filter;
  setActiveTab();
  renderQuestions();
});

function render() {
  summary.hidden = questions.length === 0;
  tabs.hidden = questions.length === 0;
  updateSummary();
  renderQuestions();
}

function updateSummary() {
  document.querySelector('#totalCount').textContent = questions.length;
  document.querySelector('#choiceCount').textContent = questions.filter(q => q.type === 'choice').length;
  document.querySelector('#blankCount').textContent = questions.filter(q => q.type === 'blank').length;
  document.querySelector('#submittedCount').textContent = questions.filter(q => q.submitted).length;
}

function renderQuestions() {
  questionList.innerHTML = '';
  const visible = activeFilter === 'all'
    ? questions
    : questions.filter(question => question.type === activeFilter);

  if (!visible.length && questions.length) {
    questionList.innerHTML = '<section class="empty-state">当前分类下没有题目。</section>';
    return;
  }

  visible.forEach(question => {
    const node = template.content.firstElementChild.cloneNode(true);
    const answerKeys = parseAnswerKeys(question.answer);
    const isMultiple = answerKeys.length > 1;

    node.dataset.id = question.id;
    node.querySelector('.question-index').textContent = `第 ${question.localIndex} 题`;
    node.querySelector('.question-type').textContent = question.type === 'choice'
      ? (isMultiple ? '多选题' : '选择题')
      : '填空题';
    node.querySelector('.submitted-badge').hidden = !question.submitted;
    node.querySelector('.stem').textContent = question.stem;

    const optionsBox = node.querySelector('.options');
    const blankInput = node.querySelector('.blank-input');
    if (question.type === 'choice') {
      blankInput.remove();
      question.options.forEach(option => {
        const optionButton = document.createElement('button');
        optionButton.type = 'button';
        optionButton.className = 'option';
        optionButton.dataset.key = option.key;
        optionButton.innerHTML = '<span class="option-key"></span><span class="option-text latex-content"></span>';
        optionButton.querySelector('.option-key').textContent = option.key;
        optionButton.querySelector('.option-text').textContent = option.text;
        optionButton.classList.toggle('selected', question.selected.includes(option.key) && !question.submitted);

        if (question.submitted) {
          if (answerKeys.includes(option.key)) optionButton.classList.add('correct');
          if (question.selected.includes(option.key) && !answerKeys.includes(option.key)) optionButton.classList.add('wrong');
          optionButton.disabled = true;
        } else {
          optionButton.addEventListener('click', () => {
            question.selected = toggleSelection(question.selected, option.key, isMultiple);
            renderQuestions();
          });
        }
        optionsBox.append(optionButton);
      });
    } else {
      optionsBox.remove();
      blankInput.value = question.blankText;
      blankInput.disabled = question.submitted;
      blankInput.addEventListener('input', event => {
        question.blankText = event.target.value;
      });
    }

    const submitButton = node.querySelector('.submit-answer');
    submitButton.disabled = question.submitted;
    submitButton.addEventListener('click', () => {
      if (question.type === 'choice' && !question.selected.length) {
        setStatus('请先选择一个选项，再提交选择题。', true);
        return;
      }
      question.submitted = true;
      setStatus('');
      updateSummary();
      renderQuestions();
    });

    const answerPanel = node.querySelector('.answer-panel');
    answerPanel.hidden = !question.submitted;
    node.querySelector('.answer').textContent = question.answer || '未识别到答案';
    node.querySelector('.explanation').textContent = question.explanation || '未识别到解析';

    questionList.append(node);
  });

  renderLatex(questionList);
}

function toggleSelection(selected, key, isMultiple) {
  if (!isMultiple) return [key];
  return selected.includes(key)
    ? selected.filter(item => item !== key)
    : [...selected, key];
}

function parseAnswerKeys(answer) {
  return String(answer || '')
    .toUpperCase()
    .split(/[,，、;\s]+/)
    .map(item => item.trim())
    .filter(Boolean);
}

function setActiveTab() {
  document.querySelectorAll('.tab').forEach(tab => {
    tab.classList.toggle('active', tab.dataset.filter === activeFilter);
  });
}

function renderLatex(root) {
  if (!window.renderMathInElement) return;
  window.renderMathInElement(root, {
    delimiters: [
      { left: '$$', right: '$$', display: true },
      { left: '\\[', right: '\\]', display: true },
      { left: '$', right: '$', display: false },
      { left: '\\(', right: '\\)', display: false }
    ],
    throwOnError: false
  });
}

function setStatus(message, isError = false) {
  statusBox.hidden = !message;
  statusBox.textContent = message;
  statusBox.classList.toggle('error', isError);
}

function formatSize(bytes) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))}KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
}
