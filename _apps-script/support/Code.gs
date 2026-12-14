/**
 * JAM 고객센터 (제보·신고·문의·피드백) 웹앱
 *
 * 이 파일은 저장소에 보관만 하는 사본이에요. 실제로는 'JAM 고객센터 응답' 구글 시트에 붙은
 * Apps Script 편집기에 붙여넣어 써요. (폴더 이름이 _로 시작해서 letsjam.work에는 올라가지 않아요)
 *
 * 페이지는 https://letsjam.work/support/ (저장소의 support/index.html) 에 있고,
 * 그 페이지가 이 웹앱의 /exec 주소로 POST를 보내면 doPost가 받아서
 *   - 유형에 맞는 탭(제보해요 / 신고해요 / 문의해요 / 피드백)에 한 줄 추가하고
 *   - 첨부한 사진·영상은 구글폼이 쓰던 유형별 드라이브 폴더(TYPES의 folderId)에 저장한 뒤 링크를 '첨부' 열에 적어요.
 * 값은 1행 헤더 이름을 보고 맞는 열에 넣어요. 그래서 기존 구글폼 응답 탭을 그대로 써도 되고,
 * 없는 열('첨부', '접수번호' 등)은 맨 오른쪽에 자동으로 추가돼요.
 *
 * [설치]
 * 1. 'JAM 고객센터 응답' 시트 → 확장 프로그램 > Apps Script
 * 2. 이 파일을 Code.gs에 붙여넣기 (HTML 파일은 필요 없어요)
 * 3. 함수 목록에서 setup 선택 → 실행 (권한 승인, 헤더 보강 + 드라이브 폴더 생성)
 * 4. 배포 > 새 배포 > 유형: 웹 앱
 *    - 다음 사용자로 실행: 나
 *    - 액세스 권한: 모든 사용자
 * 5. 웹 앱 URL(…/exec)을 support/index.html의 PAGE.scriptUrl에 넣기
 *
 * 코드를 수정한 뒤에는 '배포 관리 > 수정(연필) > 버전: 새 버전'으로 다시 배포해야 반영돼요.
 * ('새 배포'를 누르면 주소가 바뀌니 주의!)
 */

const CONFIG = {
  SPREADSHEET_ID: '',               // 비워두면 이 스크립트가 붙어 있는 시트를 사용
  FOLDER_NAME: 'JAM 고객센터 첨부',   // 유형에 folderId가 없거나 열 수 없을 때만 쓰는 예비 폴더
  TICKET_PREFIX: 'CS-',
  // 새 접수가 들어오면 알림 메일 받을 주소 (쉼표로 여러 개). 비워두면 메일 안 보내요
  NOTIFY_EMAILS: '',
  MAX_FILES: 3,
  MAX_FILE_MB: 25,                  // support/index.html의 PAGE.maxFileMb와 맞추기
  MAX_TOTAL_MB: 30,                 // support/index.html의 PAGE.maxTotalMb와 맞추기
  MAX_TEXT_LEN: 5000,
};

// 공통으로 쓰는 열 (헤더 이름)
const COL = {
  time: '타임스탬프',
  kind: '구분',
  contact: '이메일/닉네임',
  files: '첨부',
  ticket: '접수번호',
  status: '처리 상태',
  ua: 'UserAgent',
};
const STATUS = ['신규', '확인 중', '처리 완료', '보류'];

// support/index.html의 TYPES와 key·질문(col)을 맞춰 주세요.
// folderId: 예전 구글폼 파일 업로드 폴더('JAM에 ○○해요 (File responses)' 안의
// '스크린샷 / 화면 녹화 업로드 (File responses)'). 기존 첨부와 같은 곳에 쌓여요.
// cols에 없는 값은 저장하지 않아요 (아무 열이나 만들어지지 않게).
const TYPES = {
  report: {
    sheet: '제보해요', label: '제보해요',
    folderId: '1AjEErz7-fNDYTrrK_PiORzPu3ogVdEgXW5uWaRSeSF_ubb1pLmwXeoYxuOR641l-qWvC0Lzj',
    cols: ['상세 구분', '내용', '제보 구분', '상호명을 입력해 주세요',
      '네이버맵/카카오맵 링크나 주소를 공유해 주세요', '정정이 필요한 내용을 작성해 주세요'],
    required: a => {
      if (!a['상세 구분']) return '상세 구분을 골라 주세요.';
      const place = ['합주실 정보', '공연장 정보'].indexOf(a['상세 구분']) >= 0;
      if (place && !a['제보 구분']) return '제보 구분을 골라 주세요.';
      if (place && !a['상호명을 입력해 주세요']) return '상호명을 적어 주세요.';
      if (!place && !a['내용']) return '내용을 적어 주세요.';
      return '';
    },
  },
  abuse: {
    sheet: '신고해요', label: '신고해요',
    folderId: '1UmzI0FIrzRJ5E5VD1rH1uD7-Pw79ku3yg8LPHerkErfOy-tkqWe-VwayDZ3mg1kxjp3BOkT6',
    cols: ['상세 구분', '내용', '신고 대상자 닉네임', '발생 일시'],
    required: a => !a['내용'] ? '내용을 적어 주세요.' : !a['신고 대상자 닉네임'] ? '신고 대상자 닉네임을 적어 주세요.' : '',
  },
  ask: {
    sheet: '문의해요', label: '문의해요',
    folderId: '1vxzxxivjuKDD87WP4niQJCwaAS1xCuaSpcdUyVX_h8UdkobMbEIcKq5IPigMTGmhA4m5KrJT',
    cols: ['상세 구분', '내용'],
    required: a => !a['내용'] ? '내용을 적어 주세요.' : '',
  },
  feedback: {
    sheet: '피드백', label: '피드백',
    folderId: '1TEHHK6gdIp2UsTsUY4C_Nul4wRMuYtemA_Gq60JxnbnNkPIC9JQ4-S6x9Zb4jvRYaNDD32YB',
    cols: ['내용'],
    required: a => !a['내용'] ? '내용을 적어 주세요.' : '',
  },
};

/* ---------- 웹앱 ---------- */

function doGet() {
  const url = 'https://letsjam.work/support/';
  return HtmlService.createHtmlOutput(
    `<script>window.top.location.href="${url}";</script><a href="${url}" target="_top">JAM 고객센터로 이동</a>`);
}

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
    out = submit(p);
  } catch (err) {
    out = { ok: false, error: (err && err.message) || '저장에 실패했어요. 잠시 후 다시 시도해 주세요.' };
  }
  return ContentService.createTextOutput(JSON.stringify(out))
    .setMimeType(ContentService.MimeType.JSON);
}

/* ---------- 최초 1회 실행 ---------- */

// 기존 탭과 데이터는 지우지 않아요. 없는 탭은 만들고, 없는 열만 오른쪽에 붙여요.
function setup() {
  Object.keys(TYPES).forEach(key => {
    const t = TYPES[key];
    const sh = getTab_(t.sheet);
    ensureCols_(sh, [COL.time, COL.kind].concat(t.cols, [COL.contact, COL.files, COL.ticket, COL.status, COL.ua]));
    const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
    const statusCol = headers.indexOf(COL.status) + 1;
    sh.getRange(2, statusCol, Math.max(sh.getMaxRows() - 1, 1))
      .setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(STATUS, true).build());
  });
  // 폴더를 열 수 있는지 미리 확인해요 (권한 승인도 여기서 받아요)
  Object.keys(TYPES).forEach(key => Logger.log('%s 첨부 폴더: %s', TYPES[key].label, getFolder_(TYPES[key]).getName()));
  Logger.log('준비 완료');
}

/* ---------- 접수 ---------- */

function submit(p) {
  if (!p) throw new Error('빈 내용이에요.');
  const t = TYPES[p.type];
  if (!t) throw new Error('어떤 내용인지 골라 주세요.');
  // 사람에게는 안 보이는 칸이 채워져 있으면 봇이에요. 성공한 척하고 저장은 안 해요
  if (p.website) return { ok: true, ticket: '접수 완료' };

  const src = p.answers || {};
  const a = {};
  t.cols.forEach(c => { if (src[c] != null && String(src[c]).trim()) a[c] = clean_(src[c]); });
  const missing = t.required(a);
  if (missing) throw new Error(missing);
  const contact = clean_(p.contact).slice(0, 100);

  const list = Array.isArray(p.files) ? p.files.filter(f => f && f.data) : [];
  if (list.length > CONFIG.MAX_FILES) throw new Error(`파일은 ${CONFIG.MAX_FILES}개까지 올릴 수 있어요.`);

  // 번호는 락 안에서 따로 센 값으로 매겨요 (행을 지워도 겹치지 않게)
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  let ticket;
  try {
    const props = PropertiesService.getScriptProperties();
    const seq = Number(props.getProperty('TICKET_SEQ') || 0) + 1;
    props.setProperty('TICKET_SEQ', String(seq));
    ticket = CONFIG.TICKET_PREFIX + String(seq).padStart(4, '0');
  } finally {
    lock.releaseLock();
  }

  // 첨부는 락 밖에서 먼저 저장 (시간이 걸릴 수 있어서)
  const urls = saveFiles_(list, ticket, t);

  const row = Object.assign({}, a);
  row[COL.time] = new Date();
  row[COL.kind] = t.label;
  row[COL.contact] = contact;
  row[COL.files] = urls.join('\n');
  row[COL.ticket] = ticket;
  row[COL.status] = '신규';
  row[COL.ua] = clean_(p.userAgent).slice(0, 300);

  const sh = getTab_(t.sheet);
  lock.waitLock(20000);
  try {
    const headers = ensureCols_(sh, Object.keys(row));
    appendWithRetry_(sh, headers.map(h => (h in row ? row[h] : '')));
  } finally {
    lock.releaseLock();
  }

  notify_(ticket, t, a, contact, urls, sh);
  return { ok: true, ticket };
}

/* ---------- 내부 함수 ---------- */

function getSpreadsheet_() {
  return CONFIG.SPREADSHEET_ID
    ? SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID)
    : SpreadsheetApp.getActiveSpreadsheet();
}

function getTab_(name) {
  const ss = getSpreadsheet_();
  return ss.getSheetByName(name) || ss.insertSheet(name);
}

// 1행 헤더에 없는 열을 오른쪽에 붙이고, 최종 헤더 목록을 돌려줘요
function ensureCols_(sh, names) {
  const last = sh.getLastColumn();
  const headers = last ? sh.getRange(1, 1, 1, last).getValues()[0].map(String) : [];
  const add = names.filter((n, i) => headers.indexOf(n) < 0 && names.indexOf(n) === i);
  if (add.length) {
    if (sh.getMaxColumns() < headers.length + add.length) {
      sh.insertColumnsAfter(Math.max(sh.getMaxColumns(), 1), headers.length + add.length - sh.getMaxColumns());
    }
    sh.getRange(1, headers.length + 1, 1, add.length).setValues([add]).setFontWeight('bold');
    if (sh.getFrozenRows() < 1) sh.setFrozenRows(1);
  }
  return headers.concat(add);
}

function getFolder_(t) {
  if (t && t.folderId) {
    try {
      return DriveApp.getFolderById(t.folderId);
    } catch (e) {
      Logger.log('%s 폴더를 열 수 없어 예비 폴더에 저장해요: %s', t.label, e);
    }
  }
  const it = DriveApp.getFoldersByName(CONFIG.FOLDER_NAME);
  return it.hasNext() ? it.next() : DriveApp.createFolder(CONFIG.FOLDER_NAME);
}

function saveFiles_(list, ticket, t) {
  if (!list.length) return [];
  const blobs = list.map(f => {
    const mime = String(f.mimeType || '');
    if (!/^(image|video)\//.test(mime)) throw new Error('사진이나 영상만 첨부할 수 있어요.');
    const bytes = Utilities.base64Decode(f.data);
    if (bytes.length > CONFIG.MAX_FILE_MB * 1024 * 1024) throw new Error(`파일은 한 개에 ${CONFIG.MAX_FILE_MB}MB 이하로 올려 주세요.`);
    return { bytes, mime, name: f.name };
  });
  const total = blobs.reduce((s, b) => s + b.bytes.length, 0);
  if (total > CONFIG.MAX_TOTAL_MB * 1024 * 1024) throw new Error(`파일을 모두 합쳐 ${CONFIG.MAX_TOTAL_MB}MB까지 올릴 수 있어요.`);

  const folder = getFolder_(t);
  const stamp = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyMMdd_HHmmss');
  // 공유 설정은 건드리지 않아요 → 소유자(나)만 열 수 있음
  return blobs.map((b, i) => {
    const ext = (String(b.name || '').match(/\.[a-z0-9]+$/i) || [''])[0];
    const name = `${ticket}_${t.label}_${stamp}${blobs.length > 1 ? '_' + (i + 1) : ''}${ext}`;
    return folder.createFile(Utilities.newBlob(b.bytes, b.mime, name)).getUrl();
  });
}

// 알림 메일이 실패해도 접수는 된 거라 에러를 밖으로 던지지 않아요
function notify_(ticket, t, a, contact, urls, sh) {
  if (!CONFIG.NOTIFY_EMAILS) return;
  try {
    const lines = Object.keys(a).map(k => `${k}: ${a[k]}`);
    MailApp.sendEmail({
      to: CONFIG.NOTIFY_EMAILS,
      subject: `[JAM ${t.label} ${ticket}] ${a['상세 구분'] || ''} ${String(a['내용'] || a['상호명을 입력해 주세요'] || '').slice(0, 40)}`.trim(),
      body: lines.concat([
        '',
        `연락처: ${contact || '-'}`,
        urls.length ? `첨부:\n${urls.join('\n')}` : '첨부 없음',
        `시트: ${sh.getParent().getUrl()}#gid=${sh.getSheetId()}`,
      ]).join('\n'),
    });
  } catch (e) {
    Logger.log('알림 메일 실패: %s', e);
  }
}

function appendWithRetry_(sheet, row) {
  for (let i = 1; i <= 3; i++) {
    try {
      sheet.appendRow(row);
      return;
    } catch (e) {
      if (i === 3) throw e;
      Utilities.sleep(2000 * i);
    }
  }
}

// 수식 주입 방지(=, +, -, @로 시작하면 앞에 ' 추가) + 길이 제한
function clean_(v) {
  let s = String(v == null ? '' : v).trim().slice(0, CONFIG.MAX_TEXT_LEN);
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return s;
}
