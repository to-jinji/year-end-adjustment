// 回答内容Excel（1人1行＋添付書類一覧）の取得と組み立て。
// 扶養親族・保険料・前職・その他所得は人数/件数が最も多い人に合わせて列を横に増やす。

export const ANSWER_STATUSES=['入力中','提出済み','確認中','修正依頼','完了'];

const SELECT=[
  'id,status,submitted_at,post_submit_editing',
  'staff_members!inner(staff_id,display_name,birth_date)',
  'staff_section_progress(section_key)',
  'staff_basic_info(*)','staff_income_info(*)','staff_other_income_items(*)',
  'staff_spouse_info(*)','staff_dependents(*)','staff_insurance_entries(*)',
  'staff_previous_employment_summary(*)','staff_previous_employments(*)',
  'staff_housing_loan_info(*)','staff_documents(id,category,original_name,created_at)'
].join(',');

export async function fetchAnswers(supabase,year){
  const pageSize=200;const all=[];
  for(let from=0;;from+=pageSize){
    const {data,error}=await supabase.from('staff_assignments').select(SELECT)
      .eq('year',year).in('status',ANSWER_STATUSES)
      .order('id',{ascending:true}).range(from,from+pageSize-1);
    if(error)throw new Error(`回答内容を取得できませんでした。（${error.message}）`);
    all.push(...(data||[]));
    if((data||[]).length<pageSize)return all;
  }
}

const one=v=>(Array.isArray(v)?v[0]:v)||null;
const many=(v,key)=>[...(v||[])].sort((a,b)=>String(a[key]??'9999').localeCompare(String(b[key]??'9999')));
const day=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''))?String(v).replace(/-/g,'/'):String(v??'');
const dateTime=v=>v?new Date(v).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}):'';
const postal=v=>{const d=String(v??'').replace(/[^0-9]/g,'');return d.length===7?`${d.slice(0,3)}-${d.slice(3)}`:String(v??'')};
const yesNo=(a,b)=>v=>v===true?a:v===false?b:'';
const ari=yesNo('あり','なし'),hai=yesNo('はい','いいえ'),gaitou=yesNo('該当','');

// [見出し, DB列, 変換]
const BASIC=[['フリガナ','name_kana'],['郵便番号','postal_code',postal],['住所','address'],['世帯主の氏名','household_head_name'],['世帯主との続柄','relationship_to_household_head']];
const INCOME=[['他社給与見込額','other_salary_income'],['給与以外の所得合計','other_income'],['本人_障害者区分','disability_category'],['本人_寡婦・ひとり親','widow_single_parent'],['本人_勤労学生','working_student',gaitou],['本人_障害者・勤労学生の内容','disability_student_detail'],['本人_異動年月日','self_change_date',day],['本人_異動事由','self_change_reason'],['本人・所得_備考','note']];
const OTHER_INCOME=[['種類','income_type'],['金額','amount'],['備考','note']];
const PERSON=[['所得見込額','estimated_income'],['障害者区分','disability_category'],['同居','living_together',yesNo('同居','別居')],['別居住所','address'],['非居住者','nonresident',gaitou]];
const RETIRE=[['退職手当等','has_retirement_income',ari],['退職所得を除く所得見積額','retirement_income_estimate'],['退職手当等欄_障害者区分','retirement_disability_category'],['退職手当等欄_寡婦・ひとり親','retirement_widow_single_parent']];
const CHANGE=[['異動年月日','change_date',day],['異動事由','change_reason']];
const SPOUSE=[['氏名','spouse_name'],['フリガナ','spouse_name_kana'],['生年月日','birth_date',day],...PERSON,['送金額等','livelihood_support_amount'],...CHANGE,...RETIRE];
const DEPENDENT=[['氏名','name'],['フリガナ','name_kana'],['続柄','relationship'],['生年月日','birth_date',day],['扶養親族区分','dependent_category'],...PERSON,['非居住者区分','nonresident_reason'],['送金額等','livelihood_support_amount'],['控除対象外国外扶養親族','resident_tax_excluded_foreign_dependent',gaitou],...CHANGE,['他の所得者が控除','other_income_earner_claims',gaitou],['他の所得者_氏名','other_income_earner_name'],['他の所得者_続柄','other_income_earner_relationship'],['他の所得者_住所','other_income_earner_address'],...RETIRE];
const INSURANCE=[['種類','insurance_type'],['保険会社・支払先','company_name'],['契約者・支払者','policyholder_name'],['受取人','beneficiary_name'],['支払額','paid_amount'],['備考','note']];
const PREVIOUS=[['勤務先名','employer_name'],['退職日','retirement_date',day],['支払金額','payment_amount'],['源泉徴収税額','withholding_tax'],['社会保険料等','social_insurance'],['備考','note']];
const HOUSING=[['初年度','first_year',hai],['居住開始日','move_in_date',day],['年末残高','year_end_balance'],['連帯債務割合(%)','joint_debt_ratio'],['控除額','deduction_amount'],['備考','note']];

const heads=(defs,prefix='')=>defs.map(([label])=>prefix+label);
const cells=(defs,record)=>defs.map(([,key,format])=>{const v=record?.[key];return v===null||v===undefined?'':format?format(v):v});

const SECTIONS=[['basic','基本情報'],['income','本人・所得情報'],['spouse_dependents','配偶者・扶養'],['insurance','保険料控除'],['previous_employment','前職・源泉徴収票'],['housing_loan','住宅ローン控除'],['documents','必要書類']];
const LIFE=['新生命保険料（一般）','旧生命保険料（一般）','介護医療保険料','新個人年金保険料','旧個人年金保険料'];

// DB関数 staff_required_documents と同じ条件で、不足している必要書類を求める。
function missingDocuments(r){
  const insurance=types=>r.insurance.filter(x=>types.includes(x.insurance_type)).length;
  return [
    ['前職の源泉徴収票',r.previousSummary?.has_previous_employment?r.previous.length:0],
    ['生命保険料控除証明書',insurance(LIFE)],
    ['地震保険料控除証明書',insurance(['地震保険料','旧長期損害保険料'])],
    ['社会保険料控除関係書類',insurance(['社会保険料'])],
    ['小規模企業共済等掛金払込証明書',insurance(['小規模企業共済等掛金'])],
    ['住宅借入金等特別控除関係書類',r.housing?.has_housing_loan?1:0]
  ].map(([category,need])=>[category,need-(r.documents[category]||0)]).filter(([,lack])=>lack>0);
}

// documentUrl(id): 書類を表示する管理ページのURLを返す関数
export function buildAnswersTables(assignments,documentUrl){
  const people=assignments.map(a=>{
    const files=many(a.staff_documents,'created_at');
    const documents={};for(const d of files)documents[d.category]=(documents[d.category]||0)+1;
    return {a,member:one(a.staff_members)||{},files,documents,
      done:new Set((a.staff_section_progress||[]).map(x=>x.section_key)),
      basic:one(a.staff_basic_info),income:one(a.staff_income_info),spouse:one(a.staff_spouse_info),
      housing:one(a.staff_housing_loan_info),previousSummary:one(a.staff_previous_employment_summary),
      otherIncome:many(a.staff_other_income_items,'created_at'),dependents:many(a.staff_dependents,'birth_date'),
      insurance:many(a.staff_insurance_entries,'created_at'),previous:many(a.staff_previous_employments,'retirement_date')};
  }).sort((x,y)=>String(x.member.staff_id).localeCompare(String(y.member.staff_id),'ja',{numeric:true}));

  const groups=[['otherIncome','その他所得',OTHER_INCOME],['dependents','扶養',DEPENDENT],['insurance','保険',INSURANCE],['previous','前職',PREVIOUS]];
  const width=Object.fromEntries(groups.map(([key])=>[key,Math.max(0,...people.map(p=>p[key].length))]));
  const groupHeads=key=>{const [,label,defs]=groups.find(g=>g[0]===key);return Array.from({length:width[key]},(_,i)=>heads(defs,`${label}${i+1}_`)).flat()};
  const groupCells=(key,p)=>{const defs=groups.find(g=>g[0]===key)[2];return Array.from({length:width[key]},(_,i)=>cells(defs,p[key][i])).flat()};
  const fileWidth=Math.max(0,...people.map(p=>p.files.length));
  const link=(text,d)=>({text,hyperlink:documentUrl(d.id)});
  const status=p=>['提出済み','確認中'].includes(p.a.status)&&p.a.post_submit_editing?`${p.a.status}（修正中）`:p.a.status;
  // 件数が0のとき、入力完了なら「なし」、未入力なら空欄にして区別する。
  const presence=(list,done)=>list.length?'あり':done?'なし':'';

  const header=['スタッフID','氏名','生年月日','状態','提出日時','未完了の項目',
    '不足している必要書類',...Array.from({length:fileWidth},(_,i)=>`添付書類${i+1}`),
    ...heads(BASIC),...heads(INCOME),...groupHeads('otherIncome'),
    '配偶者の有無',...heads(SPOUSE,'配偶者_'),'扶養親族の人数',...groupHeads('dependents'),
    '保険料控除の有無',...groupHeads('insurance'),'前職の有無',...groupHeads('previous'),
    '住宅ローン控除の有無',...heads(HOUSING,'住宅ローン_')];

  const rows=people.map(p=>{
    const missing=missingDocuments(p);
    const incomplete=SECTIONS.filter(([key])=>!p.done.has(key)||(key==='documents'&&missing.length)).map(([,label])=>label);
    const spouse=p.spouse?.has_spouse?p.spouse:null,housing=p.housing?.has_housing_loan?p.housing:null;
    return [p.member.staff_id,p.member.display_name,day(p.member.birth_date),status(p),dateTime(p.a.submitted_at),incomplete.join('、'),
      missing.map(([c,lack])=>`${c}×${lack}`).join('、'),...Array.from({length:fileWidth},(_,i)=>p.files[i]?link(p.files[i].category,p.files[i]):''),
      ...cells(BASIC,p.basic),...cells(INCOME,p.income),...groupCells('otherIncome',p),
      ari(p.spouse?.has_spouse),...cells(SPOUSE,spouse),
      p.dependents.length||(p.done.has('spouse_dependents')?0:''),...groupCells('dependents',p),
      presence(p.insurance,p.done.has('insurance')),...groupCells('insurance',p),
      ari(p.previousSummary?.has_previous_employment),...groupCells('previous',p),
      ari(p.housing?.has_housing_loan),...cells(HOUSING,housing)];
  });
  const documentHeader=['スタッフID','氏名','状態','書類の種類','ファイル名','登録日時','書類を開く'];
  const documentRows=people.flatMap(p=>p.files.map(d=>[p.member.staff_id,p.member.display_name,status(p),d.category,d.original_name,dateTime(d.created_at),link('開く',d)]));
  return [{name:'回答内容',header,rows,frozen:2},{name:'添付書類一覧',header:documentHeader,rows:documentRows,frozen:2}];
}

let excelLoading=null;
function loadExcel(){
  return excelLoading??=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src=new URL('./vendor/exceljs-4.4.0.min.js',import.meta.url).href;
    script.onload=()=>resolve(window.ExcelJS);
    script.onerror=()=>{excelLoading=null;script.remove();reject(new Error('Excel出力の準備に失敗しました。もう一度お試しください。'))};
    document.head.appendChild(script);
  });
}

const textWidth=v=>[...String(v?.text??v??'')].reduce((n,c)=>n+(c.charCodeAt(0)<256?1:2),0);

export async function answersToExcel(sheets){
  const ExcelJS=await loadExcel();
  const book=new ExcelJS.Workbook();
  for(const {name,header,rows,frozen} of sheets){
    const sheet=book.addWorksheet(name,{views:[{state:'frozen',xSplit:frozen,ySplit:1}]});
    sheet.addRow(header);
    rows.forEach(row=>sheet.addRow(row.map(v=>v===''?null:typeof v==='string'?v.replace(/\s*[\r\n]+\s*/g,' '):v)));
    sheet.getRow(1).eachCell(cell=>{cell.font={bold:true};cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFE8EDF5'}}});
    sheet.autoFilter={from:{row:1,column:1},to:{row:1,column:header.length}};
    header.forEach((label,i)=>{
      sheet.getColumn(i+1).width=Math.min(40,Math.max(textWidth(label)+4,...rows.map(row=>textWidth(row[i])+2)));
    });
    sheet.eachRow((row,number)=>{if(number>1)row.eachCell(cell=>{
      if(typeof cell.value==='number')cell.numFmt=Number.isInteger(cell.value)?'#,##0':'#,##0.##';
      else if(cell.value?.hyperlink)cell.font={color:{argb:'FF0563C1'},underline:true};
    })});
  }
  return book.xlsx.writeBuffer();
}
