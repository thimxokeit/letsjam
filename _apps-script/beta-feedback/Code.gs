/**
 * JAM 안드로이드 베타 피드백 + 버그·문의(QA) 웹앱
 *
 * 이 파일은 저장소에 보관만 하는 사본이에요. 실제로는 구글 시트에 붙은 Apps Script 편집기에 붙여넣어 써요.
 * (폴더 이름이 _로 시작해서 letsjam.work에는 올라가지 않아요)
 *
 * 안내·피드백 페이지는 https://thimxokeit.github.io/letsjam/android-beta-test/ (저장소의 android-beta-test/index.html) 에 있고,
 * 그 페이지가 이 웹앱의 /exec 주소로 POST를 보내면 doPost가 받아서 시트에 저장해요.
 *   - 피드백 탭 → '응답' 탭에 한 줄 (테스터당 보통 한 번)
 *   - 버그·문의 탭 → '이슈' 탭에 티켓 한 줄 (JAM-001, JAM-002 … 보낼 때마다)
 *
 * [설치]
 * 1. 응답을 받을 구글 시트를 새로 만들고 → 확장 프로그램 > Apps Script
 * 2. 이 파일을 Code.gs에 붙여넣기 (HTML 파일은 필요 없어요. 페이지는 GitHub Pages에 있어요)
 * 3. 함수 목록에서 setup 선택 → 실행 (권한 승인, 시트 헤더 + 드라이브 폴더 생성)
 *    코드를 새로 붙여넣었을 때도 한 번 더 실행해 주세요. 이미 있는 탭·데이터는 지우지 않고,
 *    '응답' 헤더를 최신으로 맞추고 없는 탭('이슈' 등)만 새로 만들어요.
 * 4. 배포 > 새 배포 > 유형: 웹 앱
 *    - 다음 사용자로 실행: 나
 *    - 액세스 권한: 모든 사용자
 * 5. 웹 앱 URL(…/exec)을 android-beta-test/index.html의 PAGE.scriptUrl에 넣기
 *
 * 코드를 수정한 뒤에는 '배포 관리 > 수정(연필) > 버전: 새 버전'으로 다시 배포해야 반영돼요.
 * 이렇게 하면 /exec 주소는 그대로라서 페이지를 고칠 필요가 없어요.
 * ('새 배포'를 누르면 주소가 바뀌니 주의!)
 */

const CONFIG = {
  SPREADSHEET_ID: '',            // 비워두면 이 스크립트가 붙어 있는 시트를 사용
  SHEET_NAME: '응답',
  FOLDER_NAME: 'JAM 베타 음성 피드백',
  ISSUE_SHEET: '이슈',
  ISSUE_FOLDER_NAME: 'JAM 베타 QA 첨부',
  ISSUE_PREFIX: 'JAM-',
  // 새 이슈가 들어오면 알림 메일 받을 주소 (쉼표로 여러 개). 비워두면 메일 안 보내요
  NOTIFY_EMAILS: '',
  MAX_AUDIO_MB: 10,
  MAX_FILE_MB: 10,
  MAX_TEXT_LEN: 5000,
};

/* ---------- 이슈(QA) 탭 ---------- */
const ISSUE_HEADERS = ['번호', '접수일', '유형', '심각도', '화면', '제목', '내용', '첨부',
  '닉네임', '이메일', '기종', '상태', '담당', '우선순위', '중복(번호)', '메모', 'UserAgent'];
const ISSUE_STATUS = ['신규', '확인', '수정 중', '해결', '보류', '중복', '답변 완료'];
const ISSUE_OWNERS = ['zig', 'yoo', 'xoy'];
const ISSUE_PRIORITY = ['P0 긴급', 'P1 높음', 'P2 보통', 'P3 낮음'];

// android-beta-test/index.html의 TASKS와 순서·개수를 맞춰주세요 (헤더 이름에만 쓰여요)
const TASK_LABELS = [
  '가입·프로필',
  '모집글 찜하기',
  '모집글 작성',
  '합주실 찾기',
  '찜 목록 확인',
];

/* ---------- 테스터 목록 탭 ---------- */
const TESTER_SHEET = '테스터';
const TESTER_HEADERS = ['ID', '이름', '연락 이메일', '구글 계정 이메일', '기종', '연락상황', 'Play 등록',
  '안내 발송일', '설치 확인일', '종료 예정일', '진행상황', '피드백 제출', '보상 발송일', '보상 지급 완료', '비고'];
const CONTACT_STATUS = ['안내 전', '안내 완료', '리마인드 보냄', '응답 없음'];
const PROGRESS_STATUS = ['설치 전', '테스트 중', '14일 완료', '중도 이탈'];

function buildHeaders_() {
  const h = ['제출시각', '닉네임', '이메일', '기종'];
  TASK_LABELS.forEach((label, i) => {
    const p = `과제${i + 1}(${label})`;
    h.push(`${p} 진행`, `${p} 쉬움(1-5)`, `${p} 코멘트`);
  });
  h.push('전체 만족도(1-5)', '추천 의향(1-5)', '좋았던 점', '아쉬웠던 점',
    '있었으면 하는 기능', '버그', '음성 파일', '개인정보 동의', 'UserAgent', '보상 선택');
  return h;
}

/* ---------- 웹앱 ---------- */

// 웹앱 주소를 브라우저로 열면 베타 페이지로 보내요 (페이지는 GitHub Pages에 있어요)
function doGet() {
  return HtmlService.createHtmlOutput(
    '<script>window.top.location.href="https://thimxokeit.github.io/letsjam/android-beta-test/";</script>' +
    '<a href="https://thimxokeit.github.io/letsjam/android-beta-test/" target="_top">JAM 베타테스트 페이지로 이동</a>');
}

// android-beta-test 페이지에서 보내는 피드백(kind: 'feedback')과 버그·문의(kind: 'issue')
// 페이지는 Content-Type: text/plain 으로 JSON을 보내요 (브라우저 CORS 사전 요청을 피하려고)
function doPost(e) {
  let out;
  try {
    let p;
    try {
      p = JSON.parse((e && e.postData && e.postData.contents) || 'null');
    } catch (err) {
      throw new Error('보낸 내용을 읽지 못했어요. 새로고침 후 다시 시도해 주세요.');
    }
    out = p && p.kind === 'issue' ? submitIssue(p) : submitFeedback(p);
  } catch (err) {
    out = { ok: false, error: (err && err.message) || '저장에 실패했어요. 잠시 후 다시 시도해 주세요.' };
  }
  return ContentService.createTextOutput(JSON.stringify(out))
    .setMimeType(ContentService.MimeType.JSON);
}

/* ---------- 최초 1회 실행 ---------- */

function setup() {
  const sheet = getSheet_();
  const headers = buildHeaders_();
  sheet.getRange(1, 1, 1, headers.length)
    .setValues([headers])
    .setFontWeight('bold')
    .setBackground('#FFECE6');
  sheet.setFrozenRows(1);
  getFolder_(CONFIG.FOLDER_NAME);
  getFolder_(CONFIG.ISSUE_FOLDER_NAME);
  setupTesters_();
  setupIssues_();
  Logger.log('준비 완료: 응답 헤더 %s개, 이슈 탭, 폴더 "%s", "%s"',
    headers.length, CONFIG.FOLDER_NAME, CONFIG.ISSUE_FOLDER_NAME);
}

// 테스터 탭이 이미 있으면 건드리지 않아요 (입력한 목록 보호)
function setupTesters_() {
  const ss = getSheet_().getParent();
  if (ss.getSheetByName(TESTER_SHEET)) return;
  const sh = ss.insertSheet(TESTER_SHEET, 0);
  const n = TESTER_HEADERS.length;
  sh.getRange(1, 1, 1, n).setValues([TESTER_HEADERS])
    .setFontWeight('bold').setBackground('#FFECE6');
  sh.setFrozenRows(1);

  // 종료 예정일: 설치한 날을 1일차로 14일째 날
  sh.getRange('J1').setFormula('={"종료 예정일";ARRAYFORMULA(IF(I2:I="","",I2:I+13))}');
  // 피드백 제출: 응답 탭 이메일(C열)에 연락 이메일이나 구글 계정 이메일이 있으면 '제출'
  sh.getRange('L1').setFormula(
    `={"피드백 제출";ARRAYFORMULA(IF(B2:B="","",IF(IF(C2:C="",0,COUNTIF('${CONFIG.SHEET_NAME}'!C:C,C2:C))` +
    `+IF(D2:D="",0,COUNTIF('${CONFIG.SHEET_NAME}'!C:C,D2:D))>0,"제출","미제출")))}`);

  const rows = sh.getMaxRows() - 1;
  const list = vals => SpreadsheetApp.newDataValidation().requireValueInList(vals, true).build();
  sh.getRange(2, 6, rows).setDataValidation(list(CONTACT_STATUS));
  sh.getRange(2, 11, rows).setDataValidation(list(PROGRESS_STATUS));
  sh.getRange(2, 7, rows).insertCheckboxes();
  sh.getRange(2, 14, rows).insertCheckboxes();
  ['H', 'I', 'J', 'M'].forEach(c => sh.getRange(`${c}2:${c}`).setNumberFormat('m/d(ddd)'));
  sh.getRange('A2:A').setNumberFormat('@');

  // 14일이 지났는데 아직 '테스트 중'이면 노란색
  sh.setConditionalFormatRules([SpreadsheetApp.newConditionalFormatRule()
    .whenFormulaSatisfied('=AND($K2="테스트 중",$J2<>"",$J2<TODAY())')
    .setBackground('#FFFAB3').setRanges([sh.getRange(2, 1, rows, n)]).build()]);
}

// 이슈 탭이 이미 있으면 건드리지 않아요 (상태·담당 입력 보호)
function setupIssues_() {
  const ss = getSheet_().getParent();
  if (ss.getSheetByName(CONFIG.ISSUE_SHEET)) return;
  const sh = ss.insertSheet(CONFIG.ISSUE_SHEET);
  const n = ISSUE_HEADERS.length;
  sh.getRange(1, 1, 1, n).setValues([ISSUE_HEADERS])
    .setFontWeight('bold').setBackground('#FFECE6');
  sh.setFrozenRows(1);
  sh.setFrozenColumns(1);

  const rows = sh.getMaxRows() - 1;
  const col = name => ISSUE_HEADERS.indexOf(name) + 1;
  const list = vals => SpreadsheetApp.newDataValidation().requireValueInList(vals, true).build();
  sh.getRange(2, col('상태'), rows).setDataValidation(list(ISSUE_STATUS));
  sh.getRange(2, col('담당'), rows).setDataValidation(list(ISSUE_OWNERS));
  sh.getRange(2, col('우선순위'), rows).setDataValidation(list(ISSUE_PRIORITY));
  sh.getRange(2, col('접수일'), rows).setNumberFormat('m/d(ddd) HH:mm');
  sh.setColumnWidth(col('제목'), 260);
  sh.setColumnWidth(col('내용'), 360);
  sh.getRange(2, col('내용'), rows).setWrap(true);

  // 앱이 꺼지는 버그는 빨간색, 해결·중복은 회색
  const all = sh.getRange(2, 1, rows, n);
  const L = c => String.fromCharCode(64 + col(c));
  sh.setConditionalFormatRules([
    SpreadsheetApp.newConditionalFormatRule()
      .whenFormulaSatisfied(`=OR($${L('상태')}2="해결",$${L('상태')}2="중복",$${L('상태')}2="답변 완료")`)
      .setFontColor('#A0A0A0').setRanges([all]).build(),
    SpreadsheetApp.newConditionalFormatRule()
      .whenFormulaSatisfied(`=$${L('심각도')}2="앱이 꺼져요"`)
      .setBackground('#FFD9D2').setRanges([all]).build(),
  ]);
}

/* ---------- 버그·문의 저장 (보낼 때마다 티켓 한 줄) ---------- */

function submitIssue(p) {
  if (!p) throw new Error('빈 내용이에요.');
  const nickname = clean_(p.nickname);
  const email = clean_(p.email);
  const title = clean_(p.title).slice(0, 200);
  const body = clean_(p.body);
  if (!clean_(p.type)) throw new Error('어떤 내용인지 골라 주세요.');
  if (!title) throw new Error('한 줄 요약을 적어 주세요.');
  if (!body) throw new Error('자세한 내용을 적어 주세요.');
  if (!nickname) throw new Error('닉네임을 입력해 주세요.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('이메일 형식을 확인해 주세요.');
  if (!p.consent) throw new Error('개인정보 수집에 동의해 주세요.');

  // 첨부는 락 밖에서 먼저 저장 (시간이 걸릴 수 있어서)
  let fileUrl = '';
  if (p.file && p.file.data) {
    fileUrl = saveFile_(p.file, nickname, CONFIG.ISSUE_FOLDER_NAME, CONFIG.MAX_FILE_MB,
      /^(image|video)\//, '사진이나 영상만 첨부할 수 있어요.');
  }

  const sheet = getIssueSheet_();
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  let ticket;
  try {
    // 번호는 행 수가 아니라 따로 센 값으로 매겨요 (행을 지워도 번호가 겹치지 않게)
    const props = PropertiesService.getScriptProperties();
    const seq = Number(props.getProperty('ISSUE_SEQ') || 0) + 1;
    props.setProperty('ISSUE_SEQ', String(seq));
    ticket = CONFIG.ISSUE_PREFIX + String(seq).padStart(3, '0');
    appendWithRetry_(sheet, [ticket, new Date(), clean_(p.type), clean_(p.severity), clean_(p.screen),
      title, body, fileUrl, nickname, email, clean_(p.device), '신규', '', '', '', '', clean_(p.userAgent)]);
  } finally {
    lock.releaseLock();
  }

  notifyIssue_(ticket, p, title, body, fileUrl, sheet);
  return { ok: true, ticket };
}

function getIssueSheet_() {
  const ss = getSheet_().getParent();
  if (!ss.getSheetByName(CONFIG.ISSUE_SHEET)) setupIssues_();
  return ss.getSheetByName(CONFIG.ISSUE_SHEET);
}

// 알림 메일이 실패해도 접수는 된 거라 에러를 밖으로 던지지 않아요
function notifyIssue_(ticket, p, title, body, fileUrl, sheet) {
  if (!CONFIG.NOTIFY_EMAILS) return;
  try {
    const sev = p.severity ? ` / ${p.severity}` : '';
    MailApp.sendEmail({
      to: CONFIG.NOTIFY_EMAILS,
      subject: `[JAM 베타 ${ticket}] ${p.type}${sev} · ${title}`,
      body: [
        `${ticket} ${p.type}${sev}`,
        `화면: ${p.screen || '-'}`,
        `제보: ${p.nickname} (${p.email}) / ${p.device || '기종 미입력'}`,
        '',
        body,
        '',
        fileUrl ? `첨부: ${fileUrl}` : '첨부 없음',
        `시트: ${sheet.getParent().getUrl()}#gid=${sheet.getSheetId()}`,
      ].join('\n'),
    });
  } catch (e) {
    Logger.log('알림 메일 실패: %s', e);
  }
}

/* ---------- 피드백 저장 ---------- */

function submitFeedback(p) {
  if (!p) throw new Error('빈 응답이에요.');
  const nickname = clean_(p.nickname);
  const email = clean_(p.email);
  if (!nickname) throw new Error('닉네임을 입력해 주세요.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('이메일 형식을 확인해 주세요.');
  if (!p.consent) throw new Error('개인정보 수집에 동의해 주세요.');
  if (!p.overall) throw new Error('전체 만족도를 골라 주세요.');

  // 음성 파일은 락 밖에서 먼저 저장 (시간이 걸릴 수 있어서)
  let audioUrl = '';
  if (p.audio && p.audio.data) {
    audioUrl = saveFile_(p.audio, nickname, CONFIG.FOLDER_NAME, CONFIG.MAX_AUDIO_MB,
      /^(audio\/|video\/mp4$|video\/3gpp$)/, '음성 파일만 첨부할 수 있어요.');
  }

  const tasks = Array.isArray(p.tasks) ? p.tasks : [];
  const row = [new Date(), nickname, email, clean_(p.device)];
  TASK_LABELS.forEach((_, i) => {
    const t = tasks[i] || {};
    row.push(clean_(t.status), num_(t.ease), clean_(t.comment));
  });
  row.push(num_(p.overall), num_(p.recommend), clean_(p.liked), clean_(p.disliked),
    clean_(p.wish), clean_(p.bugs), audioUrl, p.consent ? 'Y' : 'N', clean_(p.userAgent), clean_(p.reward));

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    appendWithRetry_(getSheet_(), row);
  } finally {
    lock.releaseLock();
  }
  return { ok: true };
}

/* ---------- 내부 함수 ---------- */

function getSheet_() {
  const ss = CONFIG.SPREADSHEET_ID
    ? SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID)
    : SpreadsheetApp.getActiveSpreadsheet();
  return ss.getSheetByName(CONFIG.SHEET_NAME) || ss.insertSheet(CONFIG.SHEET_NAME);
}

function getFolder_(name) {
  const it = DriveApp.getFoldersByName(name);
  return it.hasNext() ? it.next() : DriveApp.createFolder(name);
}

function saveFile_(file, nickname, folderName, maxMb, mimeRe, mimeError) {
  const mime = String(file.mimeType || '');
  if (!mimeRe.test(mime)) throw new Error(mimeError);
  const bytes = Utilities.base64Decode(file.data);
  if (bytes.length > maxMb * 1024 * 1024) {
    throw new Error(`파일은 ${maxMb}MB 이하로 올려 주세요.`);
  }
  const stamp = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyMMdd_HHmmss');
  const ext = (String(file.name || '').match(/\.[a-z0-9]+$/i) || [''])[0];
  const name = `${stamp}_${nickname.replace(/[\\/:*?"<>|]/g, '')}${ext}`;
  // 공유 설정은 건드리지 않아요 → 소유자(나)만 열 수 있음
  return getFolder_(folderName).createFile(Utilities.newBlob(bytes, mime, name)).getUrl();
}

function appendWithRetry_(sheet, row) {
  for (let i = 1; i <= 3; i++) {
    try {
      sheet.appendRow(row);
      return;
    } catch (e) {
      if (i === 3) throw e;
      Utilities.sleep(2000 * i); // 2초, 4초
    }
  }
}

// 수식 주입 방지(=, +, -, @로 시작하면 앞에 ' 추가) + 길이 제한
function clean_(v) {
  let s = String(v == null ? '' : v).trim().slice(0, CONFIG.MAX_TEXT_LEN);
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return s;
}

function num_(v) {
  const n = Number(v);
  return n >= 1 && n <= 5 ? n : '';
}
