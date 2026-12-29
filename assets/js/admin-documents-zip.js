// 添付書類の一括ダウンロード（zip）。TO WORKS の「年末調整」に取り込むための形式で、
// 「2026年／社員番号_氏名／社員番号_氏名_項目名」に分け、対応表（manifest.json）を付ける。
let zipLoading=null;
function loadZip(){
  return zipLoading??=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src=new URL('./vendor/jszip-3.10.1.min.js',import.meta.url).href;
    script.onload=()=>resolve(window.JSZip);
    script.onerror=()=>{zipLoading=null;script.remove();reject(new Error('zipの準備に失敗しました。もう一度お試しください。'))};
    document.head.appendChild(script);
  });
}
const clean=s=>String(s??'').replace(/[\x00-\x1f\x7f\\/:*?"<>|]/g,'').replace(/[\s　]+/g,' ').trim();
const extensionOf=d=>{
  const byType={'application/pdf':'pdf','image/jpeg':'jpg','image/png':'png','image/heic':'heic','image/heif':'heif'}[d.mime_type];
  return byType||(/\.([A-Za-z0-9]{1,5})$/.exec(d.storage_path||d.original_name||'')?.[1]||'bin').toLowerCase();
};
const one=v=>(Array.isArray(v)?v[0]:v)||null;

export async function documentsToZip(supabase,year,onProgress=()=>{}){
  const JSZip=await loadZip();
  const rows=[];
  for(let from=0;;from+=500){
    const {data,error}=await supabase.from('staff_documents')
      .select('id,category,storage_path,original_name,mime_type,created_at,staff_assignments!inner(year,staff_members!inner(staff_id,display_name))')
      .eq('staff_assignments.year',year).order('created_at',{ascending:true}).order('id',{ascending:true}).range(from,from+499);
    if(error)throw new Error(`添付書類の一覧を取得できませんでした。（${error.message}）`);
    rows.push(...(data||[]));
    if((data||[]).length<500)break;
  }
  if(!rows.length)throw new Error('添付書類がありません。');
  const zip=new JSZip();const manifest=[];const failed=[];const used=new Map();let done=0;
  const items=rows.map(d=>{
    const member=one(one(d.staff_assignments)?.staff_members)||{};
    const person=`${clean(member.staff_id)}_${clean(member.display_name)}`;
    const base=`${year}年/${person}/${person}_${clean(d.category)}`;
    const n=(used.get(base)||0)+1;used.set(base,n);
    return {d,member,path:`${base}${n>1?`_${n}`:''}.${extensionOf(d)}`};
  });
  const queue=[...items];
  await Promise.all(Array.from({length:4},async()=>{
    for(let item=queue.shift();item;item=queue.shift()){
      const {d,member,path}=item;
      const {data,error}=await supabase.storage.from('year-end-adjustment-documents').download(d.storage_path);
      if(error||!data)failed.push(path);
      else{
        zip.file(path,data);
        manifest.push({id:d.id,staff_id:member.staff_id,category:d.category,original_name:d.original_name,mime_type:data.type||d.mime_type||'',created_at:d.created_at,path});
      }
      onProgress(++done,items.length);
    }
  }));
  if(!manifest.length)throw new Error('添付書類を1件も取得できませんでした。');
  zip.file('manifest.json',JSON.stringify({year,documents:manifest},null,1));
  return {blob:await zip.generateAsync({type:'blob'}),count:manifest.length,failed};
}
