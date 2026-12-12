import { supabase, isSupabaseConfigured } from './supabase.js';
import { cleanResourceUrl, validateCampusFile } from './fileRules.js';

function requireCampus(){if(!isSupabaseConfigured||!supabase)throw new Error('Connect Supabase in .env before saving campus data.')}
function check({data,error}){if(error)throw error;return data}

export async function loadMyClasses(user,role,{includeArchived=false}={}){
  requireCampus();
  const classFields='id,code,name,department,course_level,term,description,branch_id,academic_session_id,is_archived,branch:branches!classes_branch_id_fkey(name,code,is_active),session:academic_sessions!classes_academic_session_id_fkey(name,is_active)';
  if(role==='student'){
    const memberships=check(await supabase.from('class_memberships').select('class_id').eq('student_id',user.id).eq('status','active'));
    if(!memberships.length)return [];
    return check(await supabase.from('classes').select(classFields).in('id',[...new Set(memberships.map(x=>x.class_id))]).eq('is_archived',false)).filter(c=>c.branch?.is_active);
  }
  if(role==='teacher'){
    const direct=await supabase.from('class_teachers').select('class_id').eq('teacher_id',user.id);
    if(direct.error)throw direct.error;
    const classIds=[...new Set((direct.data||[]).map(x=>x.class_id).filter(Boolean))];
    if(!classIds.length)return [];
    const classes=check(await supabase.from('classes').select(classFields).in('id',classIds).eq('is_archived',false).order('code')).filter(c=>c.branch?.is_active);
    const assignments=await queryClassSubjectTeacherAssignments(user.id);
    const byClass=new Map();
    for(const item of assignments){const items=byClass.get(item.class_id)||[];items.push({id:item.class_subject_id,subject:item.subject,semester:item.semester});byClass.set(item.class_id,items)}
    return classes.map(c=>({...c,teachingSubjects:byClass.get(c.id)||[]}));
  }
  let query=supabase.from('classes').select(classFields).order('code');
  if(!includeArchived)query=query.eq('is_archived',false);
  return check(await query).filter(c=>includeArchived||c.branch?.is_active);
}
export async function loadStudentAvailableClasses(user){
  requireCampus();
  const enrollment=check(await supabase.from('campus_enrollments').select('branch_id,session_id').eq('user_id',user.id).eq('status','active').maybeSingle());
  if(!enrollment?.branch_id||!enrollment?.session_id)return [];
  const classes=check(await supabase.from('classes').select('id,code,name,department,course_level,term,branch_id,academic_session_id,branch:branches!classes_branch_id_fkey(name,code,is_active),session:academic_sessions!classes_academic_session_id_fkey(name)').eq('branch_id',enrollment.branch_id).eq('academic_session_id',enrollment.session_id).eq('is_archived',false).eq('branch.is_active',true).order('code'));
  if(!classes.length)return [];
  const memberships=check(await supabase.from('class_memberships').select('class_id,status').eq('student_id',user.id).in('class_id',classes.map(row=>row.id)));
  const statusByClass=new Map(memberships.map(row=>[row.class_id,row.status]));
  return classes.map(row=>({...row,membership_status:statusByClass.get(row.id)||null}));
}
export async function requestClassEnrollment(classId,user,registrationNumber){
  requireCampus();const cls=check(await supabase.from('classes').select('id,code').eq('id',classId).eq('is_archived',false).single());
  const existing=check(await supabase.from('class_memberships').select('id,status').eq('class_id',cls.id).eq('student_id',user.id).maybeSingle());
  if(existing){if(existing.status==='active')throw new Error('You already belong to that class.');if(existing.status==='pending')throw new Error('Your request is already waiting for teacher approval.');}
  if(existing?.status==='rejected')return check(await supabase.from('class_memberships').update({status:'pending',registration_number:registrationNumber||null,reviewed_by:null,reviewed_at:null,requested_at:new Date().toISOString()}).eq('id',existing.id).select().single());
  return check(await supabase.from('class_memberships').insert({class_id:cls.id,student_id:user.id,registration_number:registrationNumber||null,status:'pending'}).select().single());
}
export async function createClass(user,fields){
  requireCampus();
  return check(await supabase.rpc('create_campus_class',{p_class_data:{...fields,code:fields.code.trim().toUpperCase()},p_subject_ids:fields.subject_ids||[]}));
}
export async function updateClassDetails(classId,fields){requireCampus();return check(await supabase.from('classes').update(fields).eq('id',classId).select().single())}
export async function setClassArchived(classId,isArchived){requireCampus();return check(await supabase.from('classes').update({is_archived:isArchived}).eq('id',classId).select('id,is_archived').single())}
export async function listBranches({includeInactive=false}={}){requireCampus();let query=supabase.from('branches').select('id,name,code,description,is_active').order('name');if(!includeInactive)query=query.eq('is_active',true);return check(await query)}
export async function listSubjects(branchId){requireCampus();let q=supabase.from('subjects').select('id,branch_id,name,code').order('name');if(branchId)q=q.eq('branch_id',branchId);return check(await q)}
export async function loadClassSubjects(classId){
  requireCampus();
  const links=check(await supabase.from('class_subjects').select('id,class_id,branch_id,subject_id,academic_session_id,semester').eq('class_id',classId).order('semester').order('subject_id'));
  if(!links.length)return [];
  const subjects=check(await supabase.from('subjects').select('id,name,code').in('id',[...new Set(links.map(x=>x.subject_id))]));
  const byId=new Map(subjects.map(x=>[x.id,x]));
  return links.map(link=>({...link,subject:byId.get(link.subject_id)||null})).filter(x=>x.subject);
}
export async function loadClassRoutines(classIds){
  requireCampus();
  if(!classIds?.length)return [];
  const rows=check(await supabase.from('class_routines').select('id,class_id,class_subject_id,teacher_id,weekday,starts_at,ends_at,room').in('class_id',classIds).order('weekday').order('starts_at'));
  if(!rows.length)return [];
  const subjectIds=[...new Set(rows.map(row=>row.class_subject_id).filter(Boolean))];
  const classIdsWithRows=[...new Set(rows.map(row=>row.class_id))];
  const [classSubjects,classes]=await Promise.all([
    subjectIds.length?supabase.from('class_subjects').select('id,subject_id,semester').in('id',subjectIds):Promise.resolve({data:[],error:null}),
    supabase.from('classes').select('id,name,code,is_archived').in('id',classIdsWithRows),
  ]);
  if(classSubjects.error)throw classSubjects.error;
  if(classes.error)throw classes.error;
  const links=classSubjects.data||[],linkedSubjectIds=[...new Set(links.map(link=>link.subject_id))];
  const subjects=linkedSubjectIds.length?check(await supabase.from('subjects').select('id,name,code').in('id',linkedSubjectIds)):[];
  const linkById=new Map(links.map(link=>[link.id,link])),subjectById=new Map(subjects.map(subject=>[subject.id,subject])),classById=new Map((classes.data||[]).map(row=>[row.id,row]));
  return rows.map(row=>{const link=linkById.get(row.class_subject_id);return {...row,class:classById.get(row.class_id)||null,class_subject:link?{...link,subject:subjectById.get(link.subject_id)||null}:null}}).filter(row=>row.class&&!row.class.is_archived);
}
export async function loadCampusRoutines(){
  requireCampus();
  const rows=check(await supabase.from('class_routines').select('id,class_id,class_subject_id,teacher_id,weekday,starts_at,ends_at,room').order('weekday').order('starts_at'));
  if(!rows.length)return [];
  const classIds=[...new Set(rows.map(row=>row.class_id))],classSubjectIds=[...new Set(rows.map(row=>row.class_subject_id).filter(Boolean))],teacherIds=[...new Set(rows.map(row=>row.teacher_id).filter(Boolean))];
  const [classRows,subjectRows,teacherRows]=await Promise.all([
    supabase.from('classes').select('id,code,name,term,branch_id,academic_session_id,is_archived').in('id',classIds),
    classSubjectIds.length?supabase.from('class_subjects').select('id,subject_id,semester').in('id',classSubjectIds):Promise.resolve({data:[],error:null}),
    teacherIds.length?supabase.from('profiles').select('id,full_name,email').in('id',teacherIds):Promise.resolve({data:[],error:null}),
  ]);
  for(const result of [classRows,subjectRows,teacherRows])if(result.error)throw result.error;
  const classes=classRows.data||[],classSubjects=subjectRows.data||[],subjectIds=[...new Set(classSubjects.map(row=>row.subject_id))],branchIds=[...new Set(classes.map(row=>row.branch_id).filter(Boolean))],sessionIds=[...new Set(classes.map(row=>row.academic_session_id).filter(Boolean))];
  const [subjects,branches,sessions]=await Promise.all([
    subjectIds.length?supabase.from('subjects').select('id,name,code').in('id',subjectIds):Promise.resolve({data:[],error:null}),
    branchIds.length?supabase.from('branches').select('id,name,code,is_active').in('id',branchIds):Promise.resolve({data:[],error:null}),
    sessionIds.length?supabase.from('academic_sessions').select('id,name').in('id',sessionIds):Promise.resolve({data:[],error:null}),
  ]);
  for(const result of [subjects,branches,sessions])if(result.error)throw result.error;
  const classById=new Map(classes.map(row=>[row.id,row])),classSubjectById=new Map(classSubjects.map(row=>[row.id,row])),subjectById=new Map((subjects.data||[]).map(row=>[row.id,row])),branchById=new Map((branches.data||[]).map(row=>[row.id,row])),sessionById=new Map((sessions.data||[]).map(row=>[row.id,row])),teacherById=new Map((teacherRows.data||[]).map(row=>[row.id,row]));
  return rows.map(row=>{const cls=classById.get(row.class_id),link=classSubjectById.get(row.class_subject_id);return {...row,class:cls?{...cls,branch:branchById.get(cls.branch_id)||null,session:sessionById.get(cls.academic_session_id)||null}:null,class_subject:link?{...link,subject:subjectById.get(link.subject_id)||null}:null,teacher:teacherById.get(row.teacher_id)||null}}).filter(row=>row.class&&!row.class.is_archived&&row.class.branch?.is_active);
}
export async function saveClassRoutine(user,fields){
  requireCampus();
  if(!fields.class_subject_id)throw new Error('Choose the subject this routine belongs to.');
  const class_subject_id=await resolveClassSubject(user,fields.class_id,fields.class_subject_id);
  if(!fields.starts_at||!fields.ends_at||fields.starts_at>=fields.ends_at)throw new Error('Choose a valid start and end time.');
  return check(await supabase.from('class_routines').insert({...fields,class_subject_id,teacher_id:user.id,created_by:user.id}).select().single());
}
async function queryClassSubjectTeacherAssignments(teacherId){
  requireCampus();
  let assignmentsQuery=supabase.from('class_subject_teachers').select('class_id,class_subject_id,teacher_id,assigned_by,created_at').order('created_at',{ascending:false});
  if(teacherId)assignmentsQuery=assignmentsQuery.eq('teacher_id',teacherId);
  const rows=check(await assignmentsQuery);
  if(!rows.length)return [];
  const classIds=[...new Set(rows.map(x=>x.class_id))],classSubjectIds=[...new Set(rows.map(x=>x.class_subject_id))],teacherIds=[...new Set(rows.map(x=>x.teacher_id))];
  const [classSubjects,classes,teachers]=await Promise.all([
    supabase.from('class_subjects').select('id,class_id,branch_id,subject_id,academic_session_id,semester').in('id',classSubjectIds),
    supabase.from('classes').select('id,code,name,term,branch_id,academic_session_id,is_archived').in('id',classIds),
    supabase.from('profiles').select('id,full_name,email').in('id',teacherIds),
  ]);
  for(const result of [classSubjects,classes,teachers])if(result.error)throw result.error;
  const subjectIds=[...new Set((classSubjects.data||[]).map(x=>x.subject_id))],branchIds=[...new Set((classes.data||[]).map(x=>x.branch_id).filter(Boolean))],sessionIds=[...new Set((classes.data||[]).map(x=>x.academic_session_id).filter(Boolean))];
  const [subjects,branches,sessions]=await Promise.all([
    subjectIds.length?supabase.from('subjects').select('id,name,code').in('id',subjectIds):Promise.resolve({data:[],error:null}),
    branchIds.length?supabase.from('branches').select('id,name,code,is_active').in('id',branchIds):Promise.resolve({data:[],error:null}),
    sessionIds.length?supabase.from('academic_sessions').select('id,name').in('id',sessionIds):Promise.resolve({data:[],error:null}),
  ]);
  for(const result of [subjects,branches,sessions])if(result.error)throw result.error;
  const byClassSubject=new Map((classSubjects.data||[]).map(x=>[x.id,x])),byClass=new Map((classes.data||[]).map(x=>[x.id,x])),bySubject=new Map((subjects.data||[]).map(x=>[x.id,x])),byBranch=new Map((branches.data||[]).map(x=>[x.id,x])),bySession=new Map((sessions.data||[]).map(x=>[x.id,x])),byTeacher=new Map((teachers.data||[]).map(x=>[x.id,x]));
  return rows.map(x=>{const link=byClassSubject.get(x.class_subject_id),classRow=byClass.get(x.class_id),branch=byBranch.get(classRow?.branch_id);return {...x,class:classRow,branch,session:bySession.get(classRow?.academic_session_id),subject:bySubject.get(link?.subject_id),semester:link?.semester??null,teacher:byTeacher.get(x.teacher_id)}}).filter(x=>x.class&&!x.class.is_archived&&x.branch?.is_active&&x.subject);
}
export async function loadTeacherAssignments(){return queryClassSubjectTeacherAssignments()}
export async function loadTeacherClassSubjectAssignments(user){return queryClassSubjectTeacherAssignments(user.id)}
export async function getAdminCampus(){requireCampus();const {data,error}=await supabase.from('campus_admins').select('campus_id,campus:campuses(id,name,campus_code,address)').eq('user_id',(await supabase.auth.getUser()).data.user.id).limit(1).maybeSingle();if(error)throw error;if(!data)throw new Error('Your account has not been assigned to a campus yet.');return data.campus}
export async function createBranch(user,fields){requireCampus();const campus=await getAdminCampus();return check(await supabase.from('branches').insert({...fields,campus_id:campus.id,code:fields.code.trim().toUpperCase(),created_by:user.id}).select().single())}
export async function createAcademicSession(fields){requireCampus();const campus=await getAdminCampus();return check(await supabase.from('academic_sessions').insert({...fields,campus_id:campus.id}).select().single())}
export async function updateAcademicSession(sessionId,fields){requireCampus();return check(await supabase.from('academic_sessions').update(fields).eq('id',sessionId).select().single())}
export async function updateBranch(branchId,fields){requireCampus();const payload={...fields};if(payload.code)payload.code=payload.code.trim().toUpperCase();return check(await supabase.from('branches').update(payload).eq('id',branchId).select().single())}
export async function linkBranchToSession(user,sessionId,branchId){requireCampus();const campus=await getAdminCampus();return check(await supabase.from('session_branches').insert({campus_id:campus.id,session_id:sessionId,branch_id:branchId,created_by:user.id}).select().single())}
export async function listSessionBranchLinks(){requireCampus();return check(await supabase.from('session_branches').select('session_id,branch_id,current_semester,session:academic_sessions(id,name,is_active),branch:branches(id,name,code,is_active)').order('created_at'))}
export async function listSessionBranchSubjects(sessionId,branchId,semester){requireCampus();if(!sessionId||!branchId)return [];let query=supabase.from('session_branch_subjects').select('subject_id,semester').eq('session_id',sessionId).eq('branch_id',branchId);if(semester)query=query.eq('semester',Number(semester));const links=check(await query);if(!links.length)return [];const subjects=check(await supabase.from('subjects').select('id,branch_id,name,code').in('id',links.map(x=>x.subject_id)).order('name'));const semesterBySubject=new Map(links.map(x=>[x.subject_id,x.semester]));return subjects.map(subject=>({...subject,semester:semesterBySubject.get(subject.id)||1}))}
export async function addSessionBranchSubject({sessionId,branchId,name,code,semester=1,userId}){requireCampus();const campus=await getAdminCampus(),normalizedCode=code.trim().toUpperCase(),subjectSemester=Number(semester);if(!Number.isInteger(subjectSemester)||subjectSemester<1||subjectSemester>12)throw new Error('Choose a semester from 1 to 12.');let subject=check(await supabase.from('subjects').select('id,branch_id,name,code').eq('branch_id',branchId).eq('code',normalizedCode).maybeSingle());if(!subject){const created=await supabase.from('subjects').insert({branch_id:branchId,name:name.trim(),code:normalizedCode}).select('id,branch_id,name,code').single();if(created.error){if(created.error.code!=='23505')throw created.error;subject=check(await supabase.from('subjects').select('id,branch_id,name,code').eq('branch_id',branchId).eq('code',normalizedCode).maybeSingle());if(!subject)throw created.error}else subject=created.data}const existing=check(await supabase.from('session_branch_subjects').select('semester').eq('session_id',sessionId).eq('branch_id',branchId).eq('subject_id',subject.id).maybeSingle());if(existing){if(Number(existing.semester)!==subjectSemester)throw new Error(`This subject is already assigned to Semester ${existing.semester} in this batch. Remove it first before moving it.`);return subject}const {error}=await supabase.from('session_branch_subjects').insert({campus_id:campus.id,session_id:sessionId,branch_id:branchId,subject_id:subject.id,semester:subjectSemester,created_by:userId});if(error)throw error;return subject}
export async function removeSessionBranchSubject({sessionId,branchId,subjectId}){requireCampus();const {data,error}=await supabase.from('session_branch_subjects').delete().eq('session_id',sessionId).eq('branch_id',branchId).eq('subject_id',subjectId).select('subject_id').maybeSingle();if(error)throw error;if(!data)throw new Error('This subject was not removed. Refresh the curriculum list and try again.');return data}
export async function updateSessionBranchSubject({sessionId,branchId,subjectId,name,code,semester}){requireCampus();const {data,error}=await supabase.rpc('update_session_branch_subject',{p_session_id:sessionId,p_branch_id:branchId,p_subject_id:subjectId,p_name:name.trim(),p_code:code.trim().toUpperCase(),p_semester:Number(semester)});if(error)throw error;return data}
export async function updateCohortSemester(sessionId,branchId,semester){requireCampus();if(!Number.isInteger(semester)||semester<1||semester>12)throw new Error('Choose a semester from 1 to 12.');return check(await supabase.from('session_branches').update({current_semester:semester}).eq('session_id',sessionId).eq('branch_id',branchId).select('current_semester').single())}
export async function createSubject(fields){requireCampus();return check(await supabase.from('subjects').insert({...fields,code:fields.code.trim().toUpperCase()}).select().single())}
export async function assignTeacherToClassSubject({classId,classSubjectId,teacherId,adminId}){
  requireCampus();
  return check(await supabase.from('class_subject_teachers').insert({class_id:classId,class_subject_id:classSubjectId,teacher_id:teacherId,assigned_by:adminId}).select().single());
}
export async function unassignTeacherFromClassSubject({classId,classSubjectId,teacherId}){
  requireCampus();
  const removed=check(await supabase.from('class_subject_teachers').delete().eq('class_id',classId).eq('class_subject_id',classSubjectId).eq('teacher_id',teacherId).select().maybeSingle());
  if(!removed)throw new Error('That teacher is no longer assigned to this class subject. Refresh the assignment list.');
  return removed;
}
export async function unassignTeacherFromClass(classId,teacherId){
  requireCampus();
  const removed=check(await supabase.from('class_subject_teachers').delete().eq('class_id',classId).eq('teacher_id',teacherId).select('id'));
  if(!removed.length)throw new Error('That teacher has no subject assignments in this class. Refresh the assignment list.');
  return removed;
}
async function resolveClassSubject(user,classId,requested){
  const links=check(await supabase.from('class_subjects').select('id').eq('class_id',classId));
  if(!links.length)throw new Error('This class has no subject assigned yet.');
  const assigned=check(await supabase.from('class_subject_teachers').select('class_subject_id').eq('class_id',classId).eq('teacher_id',user.id));
  const allowed=new Set(assigned.map(x=>x.class_subject_id));
  if(requested){
    if(!links.some(link=>link.id===requested))throw new Error('Choose a subject that belongs to this class.');
    if(!allowed.has(requested))throw new Error('You are not assigned to this class subject. Ask the campus admin to update your assignment.');
    return requested;
  }
  const match=links.find(link=>allowed.has(link.id));
  if(match)return match.id;
  throw new Error('You are not assigned to a subject in this class.');
}
export async function loadClassRoster(classId){requireCampus();const [roster,classResult]=await Promise.all([supabase.from('class_memberships').select('student_id,registration_number,requested_at,reviewed_at,student:profiles!class_memberships_student_id_fkey(id,full_name,campus_id,email,mobile,gender,address)').eq('class_id',classId).eq('status','active'),supabase.from('classes').select('branch:branches!classes_branch_id_fkey(campus_id)').eq('id',classId).single()]);if(roster.error)throw roster.error;if(classResult.error)throw classResult.error;const rows=roster.data||[];if(!rows.length)return [];const {data:enrollments,error}=await supabase.from('campus_enrollments').select('user_id,student_code,college_registration_number,college_roll_number').eq('campus_id',classResult.data.branch?.campus_id).in('user_id',rows.map(x=>x.student_id));if(error)throw error;const codes=new Map((enrollments||[]).map(x=>[x.user_id,x]));return rows.map(x=>({...x,registration_number:codes.get(x.student_id)?.college_registration_number||x.registration_number||codes.get(x.student_id)?.student_code||x.student?.campus_id||null,roll_number:codes.get(x.student_id)?.college_roll_number||null,member_since:x.reviewed_at||x.requested_at})).sort((a,b)=>{const left=a.registration_number||'',right=b.registration_number||'';if(!left)return right?1:(a.student?.full_name||'').localeCompare(b.student?.full_name||'');if(!right)return -1;return left.localeCompare(right,undefined,{numeric:true,sensitivity:'base'})})}
export async function loadPendingClassMemberships(classIds){requireCampus();if(!classIds?.length)return [];const rows=check(await supabase.from('class_memberships').select('class_id,student_id,registration_number,requested_at,class:classes!class_memberships_class_id_fkey(code,name,term,branch:branches!classes_branch_id_fkey(code,name),session:academic_sessions!classes_academic_session_id_fkey(name)),student:profiles!class_memberships_student_id_fkey(id,full_name,email,mobile,campus_id)').in('class_id',classIds).eq('status','pending').order('requested_at'));if(!rows.length)return [];const enrollments=check(await supabase.from('campus_enrollments').select('user_id,student_code,college_registration_number,college_roll_number').in('user_id',rows.map(x=>x.student_id)));const byUser=new Map(enrollments.map(x=>[x.user_id,x]));return rows.map(row=>{const enrollment=byUser.get(row.student_id);return {...row,registration_number:enrollment?.college_registration_number||row.registration_number||enrollment?.student_code||row.student?.campus_id||null,roll_number:enrollment?.college_roll_number||null}}).sort((a,b)=>{const classOrder=(a.class?.session?.name||'').localeCompare(b.class?.session?.name||'')||(a.class?.branch?.code||'').localeCompare(b.class?.branch?.code||'')||(a.class?.code||'').localeCompare(b.class?.code||'');if(classOrder)return classOrder;return (a.registration_number||'').localeCompare(b.registration_number||'',undefined,{numeric:true,sensitivity:'base'})})}
export async function loadSessionAttendance(classId,date){requireCampus();const sessionResult=await supabase.from('attendance_sessions').select('id,state,note').eq('class_id',classId).eq('session_date',date).maybeSingle();const session=check(sessionResult);if(!session)return {session:null,records:[]};const records=check(await supabase.from('attendance_records').select('student_id,status').eq('session_id',session.id));return {session,records}}
export async function saveClassAttendance({classId,date,teacherId,rows,suspended,note}){
  requireCampus();const session=check(await supabase.from('attendance_sessions').upsert({class_id:classId,session_date:date,state:suspended?'suspended':'held',note:note||null,recorded_by:teacherId,recorded_at:new Date().toISOString()},{onConflict:'class_id,session_date'}).select('id').single());
  if(suspended){check(await supabase.from('attendance_records').delete().eq('session_id',session.id));return session}
  const records=rows.map(r=>({session_id:session.id,student_id:r.student_id,status:r.status,marked_by:teacherId}));
  if(records.length)check(await supabase.from('attendance_records').upsert(records,{onConflict:'session_id,student_id'}));return session;
}
export async function loadStudentAttendance(studentId){requireCampus();return check(await supabase.from('attendance_records').select('status,session:attendance_sessions(state,session_date,class:classes(code,name))').eq('student_id',studentId).order('created_at',{ascending:false}).limit(100))}
export async function loadStudentAssignments(classIds){requireCampus();if(!classIds.length)return [];return check(await supabase.from('assignments').select('id,class_id,class_subject_id,title,description,due_at,max_score,attachment_path,resource_url,mime_type,file_size,class:classes!assignments_class_id_fkey(name,code,term,branch:branches!classes_branch_id_fkey(name,code),session:academic_sessions!classes_academic_session_id_fkey(name)),class_subject:class_subjects!assignments_class_subject_fk(semester,subject:subjects!class_subjects_branch_id_subject_id_fkey(name,code)),submissions(id,submitted_at,score,teacher_feedback)').in('class_id',classIds).order('due_at',{ascending:true}))}
export async function loadClassMaterials(classIds){requireCampus();if(!classIds.length)return [];return check(await supabase.from('materials').select('id,class_id,class_subject_id,title,description,storage_path,resource_url,mime_type,file_size,created_at,class:classes!materials_class_id_fkey(name,code,term,branch:branches!classes_branch_id_fkey(name,code),session:academic_sessions!classes_academic_session_id_fkey(name)),class_subject:class_subjects!materials_class_subject_fk(semester,subject:subjects!class_subjects_branch_id_subject_id_fkey(name,code))').in('class_id',classIds).order('created_at',{ascending:false}))}
export async function downloadMaterial(path){requireCampus();const result=await supabase.storage.from('class-materials').createSignedUrl(path,90);return check(result).signedUrl}
export async function loadTeacherStudents(classId){return loadClassRoster(classId)}
export async function approveTeacher(id,approved){requireCampus();const campus=await getAdminCampus();const enrollment=check(await supabase.from('campus_enrollments').select('id').eq('campus_id',campus.id).eq('user_id',id).eq('status','pending').maybeSingle());if(!enrollment)throw new Error('No pending teacher request was found for this campus. Refresh the teacher list and try again.');const {error}=await supabase.rpc('review_campus_enrollment',{target_enrollment:enrollment.id,approve:approved});if(error)throw error;return {id,account_status:approved?'active':'suspended'}}
export async function reviewMembership(classId,studentId,reviewedBy,approved){requireCampus();return check(await supabase.from('class_memberships').update({status:approved?'active':'rejected',reviewed_by:reviewedBy,reviewed_at:new Date().toISOString()}).eq('class_id',classId).eq('student_id',studentId).select().single())}
async function uploadClassAttachment(classId,classSubjectId,file){validateCampusFile(file);if(!file)return {path:null,mime:null,size:null};const safe=file.name.replace(/[^a-zA-Z0-9._-]/g,'_'),path=`${classId}/${classSubjectId}/${crypto.randomUUID()}-${safe}`;check(await supabase.storage.from('class-materials').upload(path,file,{contentType:file.type||'application/octet-stream',upsert:false}));return {path,mime:file.type||null,size:file.size}}
export async function createAssignment(user,fields){requireCampus();const class_subject_id=await resolveClassSubject(user,fields.class_id,fields.class_subject_id),resource_url=cleanResourceUrl(fields.resource_url);let upload={path:null,mime:null,size:null};try{upload=await uploadClassAttachment(fields.class_id,class_subject_id,fields.file);const {file,...values}=fields;return check(await supabase.from('assignments').insert({...values,class_subject_id,resource_url,attachment_path:upload.path,mime_type:upload.mime,file_size:upload.size,created_by:user.id}).select().single())}catch(error){if(upload.path)await supabase.storage.from('class-materials').remove([upload.path]);throw error}}
export async function createSyllabusUnit(user,fields){requireCampus();const class_subject_id=await resolveClassSubject(user,fields.class_id,fields.class_subject_id),resource_url=cleanResourceUrl(fields.resource_url);let upload={path:null,mime:null,size:null};try{upload=await uploadClassAttachment(fields.class_id,class_subject_id,fields.file);const {file,...values}=fields;return check(await supabase.from('syllabus_units').insert({...values,class_subject_id,resource_url,attachment_path:upload.path,mime_type:upload.mime,file_size:upload.size,created_by:user.id}).select().single())}catch(error){if(upload.path)await supabase.storage.from('class-materials').remove([upload.path]);throw error}}
export async function saveStudyProgress(unitId,studentId,isComplete){requireCampus();return check(await supabase.from('study_progress').upsert({unit_id:unitId,student_id:studentId,is_complete:isComplete,updated_at:new Date().toISOString()},{onConflict:'unit_id,student_id'}).select().single())}
export async function uploadClassMaterial(user,{classId,classSubjectId,title,description,content_text,file,resource_url}){
  requireCampus();resource_url=cleanResourceUrl(resource_url);if(!file&&!resource_url)throw new Error('Upload a PDF/CSV or add a resource link.');const class_subject_id=await resolveClassSubject(user,classId,classSubjectId);let upload={path:null,mime:null,size:null};
  try{upload=await uploadClassAttachment(classId,class_subject_id,file);return check(await supabase.from('materials').insert({class_id:classId,class_subject_id,title,description,content_text:content_text||null,storage_path:upload.path,resource_url,mime_type:upload.mime,file_size:upload.size,uploaded_by:user.id}).select().single())}
  catch(error){if(upload.path)await supabase.storage.from('class-materials').remove([upload.path]);throw error}
}
export async function publishNotice(user,fields){requireCampus();const {audience,class_id,title,body}=fields;let campus_id;if(class_id){const cls=check(await supabase.from('classes').select('branch:branches(campus_id)').eq('id',class_id).single());campus_id=cls.branch?.campus_id}else campus_id=check(await supabase.rpc('my_campus_id'));if(!campus_id)throw new Error('Your account is not linked to a campus.');return check(await supabase.from('notices').insert({title,body,campus_id,audience_role:audience==='campus'?null:audience==='teachers'?'teacher':audience==='students'?'student':null,class_id:class_id||null,created_by:user.id}).select().single())}
export async function submitReview(user,{classId,subjectId,rating,body,reviewMonth,reviewerRole='student'}){requireCampus();return check(await supabase.from('reviews').upsert({class_id:classId,reviewer_id:user.id,subject_id:subjectId,reviewer_role:reviewerRole,rating:Number(rating),body,review_month:reviewMonth||new Date().toISOString().slice(0,7)+'-01'},{onConflict:'class_id,reviewer_id,subject_id,review_month'}).select().single())}
export async function loadPendingTeachers(){requireCampus();const campus=await getAdminCampus();const rows=check(await supabase.from('campus_enrollments').select('status,teacher:profiles!campus_enrollments_user_id_fkey(id,role,full_name,email,mobile,gender,department,job_title,address,created_at,account_status)').eq('campus_id',campus.id).eq('status','pending').order('requested_at'));return rows.map(x=>x.teacher).filter(x=>x?.role==='teacher')}
export async function listProfiles(role){requireCampus();let query=supabase.from('profiles').select('id,full_name,email,mobile,gender,address,campus_id,department,job_title,account_status,created_at,guardian_name,guardian_mobile,emergency_contact_name,emergency_contact_mobile').order('full_name');if(role)query=query.eq('role',role);const profiles=check(await query);if(role!=='student'||!profiles.length)return profiles;const enrollments=check(await supabase.from('campus_enrollments').select('user_id,student_code,college_registration_number,college_roll_number,status,branch:branches(name,code),session:academic_sessions(name)').in('user_id',profiles.map(profile=>profile.id)));const byUser=new Map(enrollments.map(enrollment=>[enrollment.user_id,enrollment]));return profiles.map(profile=>({...profile,enrollment:byUser.get(profile.id)||null}))}
export async function saveSubmission(user,assignmentId,file){
  requireCampus();if(!file)throw new Error('Choose the assignment file first.');validateCampusFile(file);const path=`${assignmentId}/${user.id}/${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g,'_')}`;
  check(await supabase.storage.from('assignment-submissions').upload(path,file,{contentType:file.type||'application/octet-stream'}));
  try{return check(await supabase.from('submissions').upsert({assignment_id:assignmentId,student_id:user.id,storage_path:path,submitted_at:new Date().toISOString()},{onConflict:'assignment_id,student_id'}).select().single())}
  catch(error){await supabase.storage.from('assignment-submissions').remove([path]);throw error}
}
