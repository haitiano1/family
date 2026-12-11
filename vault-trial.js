// Nháp trial in the Kho (0.38.0). Tiện ích → Nháp trial keeps its flows, sheets, daily statistics and Mail trial
// lưu trữ as a few JSON documents: "flows", "archive" and "flow:<key>". Each is encrypted with the Kho key (the same
// AES-256-GCM as the Kho records), so the computer and the phone see the same data once the Kho is open, and it is
// part of backups in encrypted form. Every document has a version: a save names the version it started from and
// nothing is written when another device saved in between; the browser then merges both and saves again.
// The server does not read the documents (it checks they are JSON objects of a sane size and stores them as given),
// with one exception: Đổi Family adds the old owner's account to the built-in flow Lưu trữ itself (keep, 0.51.0).
import {seal,open,TRIAL_DOC,TRIAL_DOC_MAX} from './vault-crypto.js';
export const TRIAL_DOCS_MAX=60, TRIAL_BATCH_MAX=30;
const aad=name=>'family-vault-trial-v1:'+name;
export const trialSeal=(text,key,name)=>JSON.stringify(seal(text,key,aad(name)));
export const trialOpen=(payload,key,name)=>open(JSON.parse(payload),key,aad(name),TRIAL_DOC_MAX);
export function initVaultTrial(db,{fail}){
  const one=(sql,...args)=>db.prepare(sql).get(...args),run=(sql,...args)=>db.prepare(sql).run(...args);
  const invalid=()=>fail('Dữ liệu Nháp trial không hợp lệ. Tải lại trang rồi thử lại.');
  const plain=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
  function read(row,key){try{return trialOpen(row.payload,key,row.name);}catch{fail('Không thể giải mã Nháp trial. Kiểm tra file sao lưu hoặc mở lại kho.',500);}}
  function text(value){
    if(value===null)return null;
    if(typeof value!=='string')invalid();
    if(Buffer.byteLength(value)>TRIAL_DOC_MAX)fail('Một luồng Nháp trial vượt 4 MB. Xóa bớt thống kê hoặc mail lưu trữ cũ rồi thử lại.',413);
    let parsed;try{parsed=JSON.parse(value);}catch{invalid();}if(!plain(parsed))invalid();
    return value;
  }
  // Documents whose version differs from what the browser holds (all of them on the first load), and the ones gone.
  function sync(data,key){
    if(!plain(data.versions))invalid();const known=Object.entries(data.versions);
    if(known.length>100||known.some(([name,version])=>!TRIAL_DOC.test(name)||!Number.isSafeInteger(version)||version<0))invalid();
    const versions=new Map(known),docs={},present=new Set();
    // famarchive (0.61.0) is the server's own copy for Family lưu trữ, not a Nháp trial document.
    for(const row of db.prepare("SELECT name,version,payload FROM vault_trial WHERE name!='famarchive' ORDER BY id").all()){present.add(row.name);if(versions.get(row.name)!==row.version)docs[row.name]={version:row.version,text:read(row,key)};}
    return {docs,deleted:known.filter(([name,version])=>version>0&&!present.has(name)).map(([name])=>name)};
  }
  // Nháp trial → Lưu trữ (0.51.0): Đổi Family keeps the old owner's account as a row of the built-in flow "kept", with
  // the key the server holds while the Kho is open, in the same step as the switch. The same Gmail already there is
  // replaced (its 45 days start again). Browsers merge the new version like any other save from another device.
  function keep(row,key){
    const name='flow:kept',saved=one('SELECT name,version,payload FROM vault_trial WHERE name=?',name);
    let doc={};if(saved){try{doc=JSON.parse(read(saved,key));}catch{doc={};}}if(!plain(doc))doc={};
    const rows=(Array.isArray(doc.rows)?doc.rows:[]).filter(r=>String(r?.email||'').toLowerCase()!==row.email.toLowerCase());
    const text=JSON.stringify({...doc,rows:[...rows,row]}),now=new Date().toISOString();
    if(Buffer.byteLength(text)>TRIAL_DOC_MAX)fail('Luồng Lưu trữ của Nháp trial đã đầy. Xóa bớt dòng cũ rồi thử lại.',413);
    if(saved)run('UPDATE vault_trial SET payload=?,version=version+1,updated_at=? WHERE name=?',trialSeal(text,key,name),now,name);
    else run('INSERT INTO vault_trial(name,version,payload,updated_at) VALUES (?,1,?,?)',name,trialSeal(text,key,name),now);
  }
  // All documents of one save are written together or not at all: a move between flows never duplicates or loses rows.
  function save(data,key){
    if(!plain(data.docs))invalid();const entries=Object.entries(data.docs);
    if(!entries.length||entries.length>TRIAL_BATCH_MAX)invalid();
    for(const [name,doc] of entries){if(!TRIAL_DOC.test(name)||!plain(doc)||!Number.isSafeInteger(doc.version)||doc.version<0||!Object.hasOwn(doc,'text'))invalid();text(doc.text);}
    db.exec('SAVEPOINT vault_trial_save');
    try{
      const conflicts={};
      for(const [name,doc] of entries){const row=one('SELECT name,version,payload FROM vault_trial WHERE name=?',name);if((row?.version??0)!==doc.version)conflicts[name]=row?{version:row.version,text:read(row,key)}:null;}
      if(Object.keys(conflicts).length){db.exec('RELEASE vault_trial_save');return {ok:false,conflicts};}
      const now=new Date().toISOString(),versions={};
      for(const [name,doc] of entries){
        if(doc.text===null){run('DELETE FROM vault_trial WHERE name=?',name);versions[name]=0;continue;}
        const payload=trialSeal(doc.text,key,name);
        if(doc.version)run('UPDATE vault_trial SET payload=?,version=version+1,updated_at=? WHERE name=?',payload,now,name);
        else run('INSERT INTO vault_trial(name,version,payload,updated_at) VALUES (?,1,?,?)',name,payload,now);
        versions[name]=doc.version+1;
      }
      if(one('SELECT COUNT(*) AS n FROM vault_trial').n>TRIAL_DOCS_MAX)fail('Nháp trial có quá nhiều luồng. Xóa bớt luồng không dùng rồi thử lại.',413);
      db.exec('RELEASE vault_trial_save');return {ok:true,versions};
    }catch(error){try{db.exec('ROLLBACK TO vault_trial_save; RELEASE vault_trial_save');}catch{}throw error;}
  }
  return {sync,save,keep};
}
