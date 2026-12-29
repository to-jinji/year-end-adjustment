// Excelのリンクから添付書類を1件表示する。閲覧可否はDBとStorageの権限（管理者＋2段階認証）で判定される。
import {supabase} from './supabase.js';
const message=document.getElementById('message');
const id=new URLSearchParams(location.search).get('id')||'';
document.getElementById('retry').onclick=()=>location.reload();

async function open(){
  if(!/^[0-9a-f-]{36}$/i.test(id))throw new Error('リンクが正しくありません。');
  const {data:{session}}=await supabase.auth.getSession();
  const {data:aal}=session?await supabase.auth.mfa.getAuthenticatorAssuranceLevel():{data:null};
  if(aal?.currentLevel!=='aal2'){
    message.textContent='管理者としてログインすると表示できます。ログインしたあと、この画面に戻って「もう一度開く」を押してください。';
    document.getElementById('loginActions').classList.remove('hidden');
    return;
  }
  const {data:doc,error}=await supabase.from('staff_documents').select('storage_path').eq('id',id).maybeSingle();
  if(error)throw error;
  if(!doc)throw new Error('書類が見つかりません。スタッフが削除または差し替えた可能性があります。最新のExcelを出力し直してください。');
  const {data:signed,error:signError}=await supabase.storage.from('year-end-adjustment-documents').createSignedUrl(doc.storage_path,120);
  if(signError)throw signError;
  location.replace(signed.signedUrl);
}
open().catch(err=>{message.textContent=`書類を開けませんでした。${err?.message||''}`});
