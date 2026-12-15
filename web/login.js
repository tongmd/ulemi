'use strict';
const el = id => document.getElementById(id);
const query = new URLSearchParams(location.search);
const device = query.get('device') === '1';
const next = query.get('next') || '';
const destination = device ? '/login?device=1' : /^\/(?:mini\/[\w.-]{1,96}\/|auth\/link\/[a-f0-9]{64})$/.test(next) ? next : '/';
const selected = localStorage.getItem('ulemi.language');
function regionalLanguage() {
  const native = navigator.userAgent.match(/ UlemiLocale\/(zh|en)\b/);
  if (native) return native[1];
  const tag = navigator.language || 'en';
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return /^(zh|yue)(-|$)|^[a-z]{2,3}(-[a-z]{4})?-(CN|HK|MO|TW)(-|$)/i.test(tag) ||
    /^Asia\/(Shanghai|Chongqing|Urumqi|Harbin|Hong_Kong|Macau|Taipei)$/.test(zone) ? 'zh' : 'en';
}
const zh = (selected || regionalLanguage()) === 'zh';
const t = (cn,en) => zh ? cn : en;
document.documentElement.lang = zh ? 'zh-CN' : 'en';
el('password').placeholder = t('输入工作区密码','Enter workspace password');
if (!zh) for (const node of document.querySelectorAll('[data-en]')) node.textContent = node.dataset.en;
el('language').onclick = () => {
  localStorage.setItem('ulemi.language',zh ? 'en' : 'zh');
  location.reload();
};
function notice(text = '') {
  el('notice').hidden = !text;
  el('notice').textContent = text;
}
const failed = t('登录未完成，请重试。','Sign-in was not completed. Please try again.');
if (query.has('error')) notice(failed);
function action(id,event,fn) {
  el(id).addEventListener(event,async e => {
    e.preventDefault();
    const button = e.submitter || el(id);
    if (button.disabled) return;
    button.disabled = true;
    notice();
    try { await fn(); }
    catch (error) {
      notice(error.status === 429 ? t('尝试过于频繁，请稍后再试。','Too many attempts. Try again later.') :
        error.status === 401 && id === 'verify-form' ? t('验证码无效或已过期，请重新输入或重发。','Invalid or expired code. Try again or request a new code.') :
        error.status === 401 && id === 'password-form' ? t('工作区密码有误。','Incorrect workspace password.') :
        id === 'email-form' ? t('验证码发送失败，请检查邮箱或稍后重试。','Could not send a code. Check your address or try again later.') : failed);
    } finally { button.disabled = false; }
  });
}
async function post(path,body={}) {
  const response = await fetch('/auth/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  if (!response.ok) throw response;
  if (response.status !== 204) return response.json();
}
for (const name of ['google','github']) {
  el(name).onclick = () => location.assign('/auth/'+name+'?next='+encodeURIComponent(destination));
}
action('email-form','submit',async () => {
  const email = el('email').value.trim();
  await post('email/start',{email});
  el('email-form').hidden = true;
  el('sent-to').textContent = email;
  el('verify-form').hidden = false;
  el('code').value = '';
  el('code').focus();
});
el('change').onclick = () => {
  el('verify-form').hidden = true;
  el('email-form').hidden = false;
  el('email').focus();
  notice();
};
action('verify-form','submit',async () => {
  await post('email/verify',{code:el('code').value.trim()});
  sessionStorage.removeItem('ulemi.desk');
  location.replace(destination);
});
action('password-form','submit',async () => {
  await post('owner',{password:el('password').value});
  el('password').value = '';
  sessionStorage.removeItem('ulemi.desk');
  location.replace(destination);
});
let expiry;
action('issue','click',async () => {
  const {code} = await post('device');
  el('pair-code').textContent = code;
  el('copy').hidden = false;
  el('copy').textContent = t('复制登录码','Copy code');
  clearTimeout(expiry);
  expiry = setTimeout(() => {
    el('pair-code').textContent = '';
    el('copy').hidden = true;
    notice(t('登录码已过期，请重新生成。','Code expired. Generate a new code.'));
  },180000);
});
el('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(el('pair-code').textContent);
    el('copy').textContent = t('已复制','Copied');
  } catch { notice(t('请长按登录码复制。','Press and hold the code to copy it.')); }
};
fetch('/auth/options').then(r => r.json()).then(info => {
  if (info.signed_in && device) {
    el('signin').hidden = true;
    el('device').hidden = false;
  }
  for (const name of ['google','github']) el(name).hidden = !info[name];
  document.querySelector('.divider').hidden = !info.email || !(info.google || info.github);
  el('email-form').hidden = !info.email;
  if (info.restricted) {
    document.querySelector('[for="email"]').textContent = t('邮箱（仅限已授权地址）','Email (approved addresses only)');
    document.querySelector('.verify-hint span').textContent = t('若邮箱已获授权，请查收验证码','If approved, check your inbox for a code');
  }
  const passwordOnly = !info.email && !info.google && !info.github;
  document.querySelector('.signup-note').hidden = passwordOnly;
  document.querySelector('.oauth-group').hidden = !info.google && !info.github;
  if (passwordOnly) el('private').open = true;
}).catch(() => {
  el('private').open = true;
  notice(failed);
}).finally(() => { el('private').hidden = false; });
window.addEventListener('pageshow',event => { if (event.persisted) location.reload(); });
