const uploadForm = document.querySelector('#uploadForm');
const fileInput = document.querySelector('#fileInput');
const fileName = document.querySelector('#fileName');
const parseButton = document.querySelector('#parseButton');
const statusBox = document.querySelector('#status');
const summary = document.querySelector('#summary');
const tabs = document.querySelector('#tabs');
const questionList = document.querySelector('#questionList');
const template = document.querySelector('#questionTemplate');

let questions = [];
let activeFilter = 'all';

fileInput.addEventListener('change', () => {
  fileName.textContent = fileInput.files[0]?.name || '选择文件';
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
  setStatus('正在上传并调用大模型识别题目、答案和解析...');

  try {
    const response = await fetch('/api/parse', {
      method: 'POST',
      body: formData
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || '解析失败');

    questions = data.questions.map((question, index) => ({
      ...question,
      localIndex: index + 1,
      selected: '',
      submitted: false
    }));

    activeFilter = 'all';
    document.querySelectorAll('.tab').forEach(tab => {
      tab.classList.toggle('active', tab.dataset.filter === activeFilter);
    });
    render();
    setStatus(`已生成 ${questions.length} 道题。`);
  } catch (error) {
    setStatus(error.message, true);
  } finally {
    parseButton.disabled = false;
  }
});

tabs.addEventListener('click', event => {
  const button = event.target.closest('.tab');
  if (!button) return;
  activeFilter = button.dataset.filter;
  document.querySelectorAll('.tab').forEach(tab => {
    tab.classList.toggle('active', tab === button);
  });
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

  visible.forEach(question => {
    const node = template.content.firstElementChild.cloneNode(true);
    node.dataset.id = question.id;
    node.querySelector('.question-index').textContent = `第 ${question.localIndex} 题`;
    node.querySelector('.question-type').textContent = question.type === 'choice' ? '选择题' : '填空题';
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
        optionButton.innerHTML = `<span class="option-key"></span><span class="option-text latex-content"></span>`;
        optionButton.querySelector('.option-key').textContent = option.key;
        optionButton.querySelector('.option-text').textContent = option.text;
        optionButton.classList.toggle('selected', question.selected === option.key && !question.submitted);

        if (question.submitted) {
          const correctKeys = parseAnswerKeys(question.answer);
          if (correctKeys.includes(option.key)) optionButton.classList.add('correct');
          if (question.selected === option.key && !correctKeys.includes(option.key)) optionButton.classList.add('wrong');
          optionButton.disabled = true;
        } else {
          optionButton.addEventListener('click', () => {
            question.selected = option.key;
            renderQuestions();
          });
        }
        optionsBox.append(optionButton);
      });
    } else {
      optionsBox.remove();
      blankInput.value = question.selected;
      blankInput.disabled = question.submitted;
      blankInput.addEventListener('input', event => {
        question.selected = event.target.value;
      });
    }

    const submitButton = node.querySelector('.submit-answer');
    submitButton.disabled = question.submitted;
    submitButton.addEventListener('click', () => {
      question.submitted = true;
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

function parseAnswerKeys(answer) {
  return String(answer || '')
    .toUpperCase()
    .split(/[,，、\s]+/)
    .map(item => item.trim())
    .filter(Boolean);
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
