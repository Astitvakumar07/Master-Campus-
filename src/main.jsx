import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Activity, ArrowDownToLine, ArrowRight, Bell, BookOpen, CalendarDays, Check,
  CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, ClipboardCheck, Clock3,
  FileText, GraduationCap, LayoutDashboard, Menu, MessageSquareText, Plus,
  Search, Settings, ShieldCheck, Sparkles, Users, X, BookMarked, CircleHelp,
  UserRound, Building2, CalendarCheck, Upload, LockKeyhole, LogOut,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from './supabase.js';
import { addSessionBranchSubject, approveTeacher, assignTeacherToClassSubject, createAcademicSession, createAssignment, createBranch, createClass, createSyllabusUnit, downloadMaterial, getAdminCampus, linkBranchToSession, listBranches, listProfiles, listSessionBranchLinks, listSessionBranchSubjects, loadCampusRoutines, loadClassMaterials, loadClassRoster, loadClassRoutines, loadClassSubjects, loadMyClasses, loadPendingClassMemberships, loadPendingTeachers, loadSessionAttendance, loadStudentAssignments, loadStudentAttendance, loadStudentAvailableClasses, loadTeacherAssignments, loadTeacherClassSubjectAssignments, publishNotice, removeSessionBranchSubject, requestClassEnrollment, reviewMembership, saveClassAttendance, saveClassRoutine, saveStudyProgress, saveSubmission, setClassArchived, submitReview, unassignTeacherFromClassSubject, updateAcademicSession, updateBranch, updateClassDetails, updateCohortSemester, updateSessionBranchSubject, uploadClassMaterial } from './campusData.js';
import './styles.css';

const roles = { student: 'Student', teacher: 'Teacher', admin: 'Campus admin', platform_admin: 'Platform admin' };
const localCalendarDate=(date=new Date())=>`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
async function loadRoleProfileDetails(user, profile){
  if(!user||!profile)return {};
  if(profile.role==='student'){
    const {data:enrollment,error}=await supabase.from('campus_enrollments').select('campus_id,branch_id,session_id,student_code,college_registration_number,college_roll_number,status').eq('user_id',user.id).order('requested_at',{ascending:false}).limit(1).maybeSingle();
    if(error)throw error;
    if(!enrollment)return {};
    const [branchResult,sessionResult,campusResult]=await Promise.all([
      enrollment.branch_id?supabase.from('branches').select('name,code').eq('id',enrollment.branch_id).maybeSingle():Promise.resolve({data:null,error:null}),
      enrollment.session_id?supabase.from('academic_sessions').select('name').eq('id',enrollment.session_id).maybeSingle():Promise.resolve({data:null,error:null}),
      supabase.from('campuses').select('name,campus_code').eq('id',enrollment.campus_id).maybeSingle(),
    ]);
    for(const result of [branchResult,sessionResult,campusResult])if(result.error)throw result.error;
    return {enrollment:{...enrollment,branch:branchResult.data,session:sessionResult.data,campus:campusResult.data}};
  }
  if(profile.role==='teacher')return {teachingAssignments:await loadTeacherClassSubjectAssignments(user)};
  if(profile.role==='admin')return {managedCampus:await getAdminCampus()};
  return {};
}
const navigation = {
  student: [['Overview',LayoutDashboard],['My classes',BookOpen],['Attendance',CalendarCheck],['Assignments',ClipboardCheck],['Study library',BookMarked],['Calendar & notices',CalendarDays],['Teacher reviews',MessageSquareText],['Help & support',CircleHelp]],
  teacher: [['Overview',LayoutDashboard],['My classes',BookOpen],['Attendance',CalendarCheck],['Syllabus & materials',BookMarked],['Assignments',ClipboardCheck],['Student reviews',MessageSquareText],['Notices',Bell],['Help & support',CircleHelp]],
  admin: [['Overview',LayoutDashboard],['Academics',CalendarDays],['Teaching assignments',BookMarked],['Students',GraduationCap],['Teachers',Users],['Routines',Clock3],['Attendance',CalendarCheck],['Campus notices',Bell],['Campus calendar',CalendarDays],['Activity log',Activity],['Support inbox',CircleHelp],['Classes',Building2]],
  platform_admin: [['Overview',LayoutDashboard],['Campuses',Building2]],
};
const demoStudents = [
  { name:'Aarav Kumar', initials:'AK', course:'Computer Science · Year 3', attendance:92, score:'8.7', status:'On track' },
  { name:'Priya Sharma', initials:'PS', course:'Computer Science · Year 3', attendance:84, score:'9.1', status:'On track' },
  { name:'Rohan Mehta', initials:'RM', course:'Computer Science · Year 3', attendance:68, score:'7.4', status:'Needs support' },
];
const demoClasses = [
  { code:'CS301', name:'Data Structures', students:32, time:'Mon, Wed, Fri · 9:00 AM', color:'blue' },
  { code:'CS408', name:'Machine Learning', students:28, time:'Tue, Thu · 11:00 AM', color:'violet' },
  { code:'CS220', name:'Operating Systems', students:35, time:'Mon, Thu · 2:00 PM', color:'mint' },
];

function App(){
  const [role,setRole]=useState(localStorage.getItem('mc-role')||'student');
  const [view,setView]=useState('Overview');
  const [user,setUser]=useState(null);
  const [profile,setProfile]=useState(null);
  const [authLoading,setAuthLoading]=useState(isSupabaseConfigured);
  const [menuOpen,setMenuOpen]=useState(false);
  const [authOpen,setAuthOpen]=useState(false);
  const [toast,setToast]=useState('');
  const [assistantOpen,setAssistantOpen]=useState(true);
  const [chat,setChat]=useState([{from:'ai',text:'Hi Aarav! I can help you plan your study time, understand your progress, and find what you need around campus.'}]);
  const [question,setQuestion]=useState('');
  const [quizOpen,setQuizOpen]=useState(false);
  const [quizReady,setQuizReady]=useState(false);
  const [attendance,setAttendance]=useState({});
  const [suspended,setSuspended]=useState(false);
  const [authMode,setAuthMode]=useState('login');
  const [installPrompt,setInstallPrompt]=useState(null);
  const authRevision=useRef(0);
  const navItems=navigation[role];
  const displayName=profile?.full_name || user?.user_metadata?.full_name || (role==='teacher'?'Meera Shah':role==='admin'?'Campus Admin':role==='platform_admin'?'Platform Admin':'Aarav Kumar');
  const initials=displayName.split(' ').map(x=>x[0]).join('').slice(0,2).toUpperCase();

  useEffect(()=>{
    if(!isSupabaseConfigured)return;
    let active=true;
    const loadProfile=async(currentUser,revision)=>{if(!currentUser){if(active&&revision===authRevision.current){setProfile(null);setAuthLoading(false)}return}const {data,error}=await supabase.from('profiles').select('id,role,account_status,full_name,email,mobile,gender,address,department,job_title,campus_id').eq('id',currentUser.id).single();if(!active||revision!==authRevision.current)return;if(!error&&data){let details={};try{details=await loadRoleProfileDetails(currentUser,data)}catch(detailError){console.warn('Optional profile details could not be loaded:',detailError)}if(!active||revision!==authRevision.current)return;setProfile({...data,...details,college_registration_number:details.enrollment?.college_registration_number||currentUser.user_metadata?.college_registration_number||null});setRole(data.role);localStorage.setItem('mc-role',data.role)}setAuthLoading(false)};
    supabase.auth.getSession().then(async({data})=>{if(!active)return;const revision=++authRevision.current;const currentUser=data.session?.user||null;setUser(currentUser);await loadProfile(currentUser,revision)});
    const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,session)=>{if(!active)return;const revision=++authRevision.current;const currentUser=session?.user||null;setUser(currentUser);if(!currentUser){setProfile(null);setAuthLoading(false)}else setTimeout(()=>loadProfile(currentUser,revision),0)});
    return ()=>{active=false;authRevision.current++;subscription.unsubscribe()};
  },[]);
  useEffect(()=>{if(!toast)return;const t=setTimeout(()=>setToast(''),3000);return()=>clearTimeout(t)},[toast]);
  useEffect(()=>{
    const onInstall=(event)=>{event.preventDefault();setInstallPrompt(event)};
    const onInstalled=()=>{setInstallPrompt(null);notify('Master Campus installed on this device.')};
    window.addEventListener('beforeinstallprompt',onInstall);
    window.addEventListener('appinstalled',onInstalled);
    return()=>{window.removeEventListener('beforeinstallprompt',onInstall);window.removeEventListener('appinstalled',onInstalled)};
  },[]);
  const installApp=async()=>{if(!installPrompt)return;await installPrompt.prompt();await installPrompt.userChoice;setInstallPrompt(null)};
  const changeRole=async(next)=>{
    if(isSupabaseConfigured&&user&&next!==profile?.role){
      try{
        const {error}=await supabase.auth.signOut({scope:'local'});
        if(error)throw error;
        setUser(null);setProfile(null);setAuthMode('login');setRole(next);localStorage.setItem('mc-role',next);setView('Overview');setMenuOpen(false);
        notify(`Account switched. Sign in with your ${roles[next]||'campus'} account.`);
      }catch(error){notify(`Could not switch accounts: ${error.message||'Please try again.'}`)}
      return;
    }
    setRole(next);localStorage.setItem('mc-role',next);setView('Overview');setMenuOpen(false);
  };
  const notify=(message)=>setToast(message);
  const doSignOut=async()=>{if(isSupabaseConfigured)await supabase.auth.signOut();setUser(null);setProfile(null);notify('Signed out.')};

  const sendMessage=async(text=question)=>{
    const clean=text.trim();if(!clean)return;
    setChat(prev=>[...prev,{from:'you',text:clean}]);setQuestion('');
    try{
      let context='';
      if(isSupabaseConfigured&&user&&role==='student'){
        const [attendanceRows,classes]=await Promise.all([loadStudentAttendance(user.id),loadMyClasses(user,'student')]);
        const present=attendanceRows.filter(x=>x.status==='present'||x.status==='late').length;
        const percentage=attendanceRows.length?Math.round(present/attendanceRows.length*100):null;
        context=`

Private learning context for this signed-in student only: ${classes.length} active classes; ${attendanceRows.length} recorded attendance entries; ${percentage===null?'no attendance records yet':`${percentage}% recorded attendance`}. Use this context only when relevant; do not infer scores or progress that were not provided.`;
      }
      if(!isSupabaseConfigured||!user)throw new Error('Sign in and connect Supabase to use Campus Buddy.');
      const {data,error}=await supabase.functions.invoke('campus-ai',{body:{action:'assistant',message:clean+context}});
      if(error)throw error;
      if(data?.error)throw new Error(data.error);
      setChat(prev=>[...prev,{from:'ai',text:data.answer}]);
    }catch(err){
      setChat(prev=>[...prev,{from:'ai',text:err.message||'Campus Buddy is temporarily unavailable.'}]);
    }
  };

  if(isSupabaseConfigured&&authLoading)return <div className="auth-screen"><div className="auth-loading"><span className="brand-symbol"><GraduationCap size={22}/></span><b>Connecting to your campus…</b></div></div>;
  if(isSupabaseConfigured&&!user)return <div className="auth-screen"><div className="auth-backdrop"><div className="auth-promo"><span className="brand-symbol"><GraduationCap size={24}/></span><span className="brand-word">master<span>campus</span></span><h1>Your campus.<br/>Your next chapter.</h1><p>A more connected place to learn, teach, and be part of campus life.</p><div className="auth-promo-footer"><ShieldCheck size={15}/> Secure sign-in for your campus community</div></div></div><AuthDialog mode={authMode} setMode={setAuthMode} role={role} setRole={changeRole} user={null} close={()=>{}} notify={notify} setUser={setUser} setProfile={setProfile} standalone/></div>;
  if(isSupabaseConfigured&&user&&profile?.account_status!=='active')return <div className="auth-screen"><section className="pending-card"><div className="pending-icon"><Clock3 size={24}/></div><span className="eyebrow">CAMPUS ACCESS</span><h1>{profile?.account_status==='suspended'?'Account paused':'Your account is under review'}</h1><p>{profile?.role==='teacher'?'A campus administrator needs to verify your teacher profile before you can open the teacher workspace.':'Your campus profile is not active yet. Please contact campus administration for help.'}</p><button className="btn btn-secondary" onClick={doSignOut}><LogOut size={15}/> Sign out</button></section></div>;
  return <div className="app-frame">
    {menuOpen&&<button className="scrim" aria-label="Close navigation" onClick={()=>setMenuOpen(false)}/>}
    <aside className={`sidebar ${menuOpen?'sidebar-open':''}`}>
      <a className="brand" href="#home" onClick={e=>{e.preventDefault();setView('Overview')}}><span className="brand-symbol"><GraduationCap size={22}/></span><span className="brand-word">master<span>campus</span></span></a>
      <div className="workspace-switch"><span>{isSupabaseConfigured?'YOUR WORKSPACE':'DEMO WORKSPACE'}</span><div className="select-wrap"><Building2 size={16}/><select aria-label="Switch workspace" value={role} onChange={e=>changeRole(e.target.value)}>{Object.entries(roles).map(([key,label])=><option key={key} value={key}>{label} workspace</option>)}</select><ChevronDown size={15}/></div></div>
      <div className="nav-caption">MENU</div>
      <nav className="side-nav">{navItems.map(([label,Icon])=><button key={label} className={`nav-link ${view===label?'selected':''}`} onClick={()=>{setView(label);setMenuOpen(false)}}><Icon size={18}/><span>{label}</span>{label==='Assignments'&&role==='student'&&<i>3</i>}</button>)}</nav>
      <div className="side-bottom"><div className="support-card"><div className="support-icon"><CircleHelp size={17}/></div><b>Need a hand?</b><span>We’re here to help you thrive.</span><button onClick={()=>notify('Campus support contact details will appear here.')}>Visit help centre <ArrowRight size={14}/></button></div>
        <button className={`nav-link ${view==='Settings'?'selected':''}`} onClick={()=>{setView('Settings');setMenuOpen(false)}}><Settings size={18}/><span>Settings</span></button>
        <div className="user-switch"><div className="avatar avatar-blue">{initials}</div><div className="user-meta"><b>{displayName}</b><span>{role==='student'?'Year 3 · CSE':role==='teacher'?'Computer Science':'Administrator'}</span></div><button className="more-button" title="Sign out" onClick={doSignOut}><LogOut size={16}/></button></div>
      </div>
    </aside>
    <main className="main-column">
      <header className="topbar"><div className="topbar-left"><button className="icon-btn mobile-menu" aria-label="Open menu" onClick={()=>setMenuOpen(true)}><Menu size={20}/></button><div className="breadcrumb">Workspace <ChevronRight size={14}/><b>{view}</b></div></div><div className="topbar-right">{installPrompt&&<button className="btn btn-secondary install-app" aria-label="Install Master Campus app" onClick={installApp}><ArrowDownToLine size={14}/><span>Install app</span></button>}<button className="search-trigger" onClick={()=>notify('Search your classes, assignments and materials.')}><Search size={17}/><span>Search anything...</span><kbd>⌘ K</kbd></button><button className="icon-btn notification-btn" aria-label="Notifications" onClick={()=>setView(role==='admin'?'Campus notices':'Calendar & notices')}><Bell size={19}/><i/></button><span className="top-divider"/><button className="account-pill" onClick={()=>setAuthOpen(true)}><span className="avatar avatar-blue tiny">{initials}</span><span>{user?'My account':'Sign in'}</span><ChevronDown size={14}/></button></div></header>
      <section className="workspace-content">{renderView({role,view,notify,setView,setQuizOpen,setQuizReady,quizReady,attendance,setAttendance,suspended,setSuspended,displayName,user,profile,setProfile})}</section>
    </main>
    <aside className={`assistant ${assistantOpen?'assistant-visible':''}`}>
      <div className="assistant-top"><div className="assistant-title"><div className="sparkle-icon"><Sparkles size={18}/></div><div><b>Campus Buddy</b><span>Your AI study companion</span></div></div><button className="icon-btn assistant-close" aria-label="Close assistant" onClick={()=>setAssistantOpen(false)}><X size={18}/></button></div>
      <div className="assistant-context"><Sparkles size={14}/><span>{role==='student'?'Ready to help you learn better.':role==='teacher'?'Your teaching assistant, ready when you are.':'Your campus insights assistant.'}</span></div>
      <div className="chat-area"><div className="day-marker"><span>TODAY</span></div>{chat.map((item,i)=><div key={i} className={`chat-line ${item.from==='you'?'chat-you':''}`}>{item.from==='ai'&&<div className="ai-avatar"><Sparkles size={13}/></div>}<div className={`chat-bubble ${item.from==='ai'?'bubble-ai':'bubble-user'}`}>{item.text}</div></div>)}{chat.length===1&&<div className="prompt-list"><button onClick={()=>sendMessage('What should I focus on studying today?')}>What should I study today? <ArrowRight size={13}/></button><button onClick={()=>sendMessage('Review my attendance and flag any risks.')}>Check my attendance <ArrowRight size={13}/></button><button onClick={()=>{setQuizOpen(true);setQuizReady(false)}}>Make me a quick quiz <ArrowRight size={13}/></button></div>}</div>
      <div className="assistant-footer"><div className="composer"><textarea value={question} onChange={e=>setQuestion(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();sendMessage()}}} placeholder="Ask anything about your studies..." rows="2"/><div className="composer-bottom"><span><Sparkles size={12}/> AI can make mistakes</span><button className="send-btn" aria-label="Send message" onClick={()=>sendMessage()}><ArrowRight size={17}/></button></div></div><div className="privacy-note"><LockKeyhole size={11}/> Your learning data stays private</div></div>
    </aside>
    {!assistantOpen&&<button className="assistant-reopen" onClick={()=>setAssistantOpen(true)}><Sparkles size={16}/> Ask Campus Buddy</button>}
    {toast&&<div className="toast" role="status"><CheckCircle2 size={16}/>{toast}</div>}
    {authOpen&&<AuthDialog mode={authMode} setMode={setAuthMode} role={role} setRole={changeRole} user={user} close={()=>setAuthOpen(false)} notify={notify} setUser={setUser} setProfile={setProfile}/>}
    {quizOpen&&<QuizDialog ready={quizReady} setReady={setQuizReady} close={()=>setQuizOpen(false)} notify={notify} user={user}/>}
  </div>;
}

function PageHeading({eyebrow,title,subtitle,action}){return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{subtitle}</p></div>{action&&<div className="heading-actions">{action}</div>}</div>}
function Metric({icon:Icon,label,value,detail,tone='blue'}){return <article className="metric-card"><div className={`metric-icon icon-${tone}`}><Icon size={18}/></div><div className="metric-label">{label}</div><div className="metric-value">{value}</div><div className="metric-detail">{detail}</div></article>}
function Progress({value,tone='blue'}){return <div className="progress-track"><span className={`progress-fill fill-${tone}`} style={{width:`${value}%`}}/></div>}
function Tag({children,tone='green'}){return <span className={`tag tag-${tone}`}><i/>{children}</span>}
function StudentHomeDashboard({displayName,setView,setQuizOpen,user}){
 const[data,setData]=useState({classes:[],assignments:[],attendance:[],units:0,done:0}),[error,setError]=useState(''),[loading,setLoading]=useState(true);
 useEffect(()=>{let live=true;(async()=>{try{const classes=await loadMyClasses(user,'student'),ids=classes.map(c=>c.id);if(!ids.length){if(live)setData({classes:[],assignments:[],attendance:[],units:0,done:0});return}const [assignments,attendance,units,progress]=await Promise.all([loadStudentAssignments(ids),loadStudentAttendance(user.id),supabase.from('syllabus_units').select('id').in('class_id',ids),supabase.from('study_progress').select('unit_id').eq('student_id',user.id).eq('is_complete',true)]);if(units.error)throw units.error;if(live)setData({classes,assignments,attendance,units:units.data||[],done:progress.data||[]})}catch(e){if(live)setError(e.message)}finally{if(live)setLoading(false)}})();return()=>{live=false}},[user?.id]);
 const countedAttendance=data.attendance.filter(x=>x.session?.state!=='suspended');const attendancePct=countedAttendance.length?Math.round(countedAttendance.filter(x=>['present','late'].includes(x.status)).length*100/countedAttendance.length):0;const toDo=data.assignments.filter(x=>!x.submissions?.[0]?.submitted_at);const progressPct=data.units.length?Math.round(data.done.length*100/data.units.length):0;
 return <><PageHeading eyebrow="YOUR LEARNING SPACE" title={`Welcome, ${displayName.split(' ')[0]}.`} subtitle="Your real classwork, attendance and learning progress at a glance." action={<button className="btn btn-primary" onClick={()=>setView('Assignments')}><ClipboardCheck size={16}/> View my work</button>}/>{error&&<p className="form-error">{error}</p>}<div className="metrics-grid student-metrics"><Metric icon={CalendarCheck} label="ATTENDANCE" value={loading?'…':`${attendancePct}%`} detail={`${data.attendance.length} recorded sessions`} tone="blue"/><Metric icon={ClipboardCheck} label="TO DO" value={loading?'…':String(toDo.length)} detail="Assignments not submitted" tone="violet"/><Metric icon={BookMarked} label="COURSE PROGRESS" value={loading?'…':`${progressPct}%`} detail={`${data.done.length} of ${data.units.length} study sections complete`} tone="mint"/></div><div className="dashboard-columns student-columns"><section className="panel learning-panel"><PanelHeader title="Your classes" subtitle={`${data.classes.length} active class${data.classes.length===1?'':'es'}`} action="Open curriculum" onAction={()=>setView('My classes')}/>{data.classes.length?data.classes.map((c,i)=><div className="course-progress" key={c.id}><div className={`course-mark mark-${['blue','violet','mint'][i%3]}`}><BookOpen size={18}/></div><div className="course-copy"><div><b>{c.name}</b><span>{[c.session?.name,c.branch?.name||c.department,c.term].filter(Boolean).join(' · ')||'Campus class'}</span></div></div><button className="course-check" title="Open class curriculum" onClick={()=>setView('My classes')}><ArrowRight size={15}/></button></div>):<div className="empty-state"><BookOpen size={24}/><span>Once a teacher approves your class request, your study space appears here.</span></div>}</section><section className="panel focus-panel"><div className="focus-top"><div><span className="eyebrow">YOUR NEXT BEST STEP</span><h2>{toDo.length?`${toDo.length} assignment${toDo.length===1?'':'s'} to work on`:'Keep your learning streak going'}</h2></div><div className="focus-spark"><Sparkles size={19}/></div></div><p>{toDo[0]?`${toDo[0].title}${toDo[0].due_at?` · due ${new Date(toDo[0].due_at).toLocaleDateString('en-IN')}`:''}`:'Review a study section or make a short quiz from your class material.'}</p><button className="btn btn-primary btn-wide" onClick={()=>setView(toDo.length?'Assignments':'My classes')}>{toDo.length?'Open assignments':'Review curriculum'} <ArrowRight size={15}/></button><div className="focus-divider"/><div className="quiz-invite"><div className="quiz-icon"><Sparkles size={16}/></div><div><b>Ready to check what you know?</b><span>Build a practice quiz from your class materials.</span></div><button onClick={()=>setQuizOpen(true)} aria-label="Generate a quiz"><ArrowRight size={17}/></button></div></section></div></>;
}
function StudentAIPlanner({user}){
 const[busy,setBusy]=useState(false),[plan,setPlan]=useState(''),[error,setError]=useState('');
 const generate=async()=>{setBusy(true);setError('');try{const classes=await loadMyClasses(user,'student'),ids=classes.map(c=>c.id);if(!ids.length)throw new Error('Join an approved class first so Campus Buddy can use your syllabus and assignments.');const [assignments,attendance,units,progress]=await Promise.all([loadStudentAssignments(ids),loadStudentAttendance(user.id),supabase.from('syllabus_units').select('id,title,description,class_id').in('class_id',ids).order('sort_order'),supabase.from('study_progress').select('unit_id').eq('student_id',user.id).eq('is_complete',true)]);if(units.error)throw units.error;if(progress.error)throw progress.error;const done=new Set((progress.data||[]).map(x=>x.unit_id));const classSummary=classes.map(c=>`${c.code} ${c.name} (${c.term||'current semester'})`).join('; ');const assignmentSummary=assignments.map(a=>`${a.title} | class ${a.class?.code||''} | due ${a.due_at||'not set'} | ${a.submissions?.[0]?.submitted_at?'submitted':'not submitted'}`).join('\n')||'No assignments yet';const unitSummary=(units.data||[]).map(u=>`${u.title} | ${done.has(u.id)?'complete':'not marked complete'} | ${u.description||''}`).join('\n')||'No syllabus units yet';const counts=attendance.reduce((a,x)=>(a[x.status]=(a[x.status]||0)+1,a),{});const prompt=`Create a realistic 7-day study plan for this student using only the private learning data below. Prioritize overdue/soon-due unsubmitted assignments and syllabus units not marked complete. Suggest one short, manageable study block per day, name the relevant class/unit when known, and include a short weekly review. If data is missing, say so and do not invent weak topics, scores, or deadlines. Keep it concise and encouraging.\n\nClasses: ${classSummary}\nAssignments:\n${assignmentSummary}\nSyllabus progress:\n${unitSummary}\nAttendance totals: ${JSON.stringify(counts)} (${attendance.length} records).`;const {data,error}=await supabase.functions.invoke('campus-ai',{body:{action:'assistant',message:prompt}});if(error)throw error;if(data?.error)throw new Error(data.error);setPlan(data.answer)}catch(e){setError(e.message||'Could not create a study plan.')}finally{setBusy(false)}};
 return <section className="panel notice-panel"><div className="report-spark"><Sparkles size={19}/></div><span className="eyebrow">YOUR PERSONAL STUDY COACH</span><h2>Make this week count</h2><p>Campus Buddy uses your classes, assignments and checklist progress to suggest a practical weekly plan and topics to revisit.</p><button className="btn btn-primary" disabled={busy} onClick={generate}>{busy?'Building your plan…':plan?'Refresh my weekly plan':'Create my weekly plan'} <Sparkles size={15}/></button>{error&&<p className="form-error">{error}</p>}{plan&&<div className="quiz-review"><div style={{whiteSpace:'pre-wrap'}}>{plan}</div></div>}</section>;
}
function TeacherHomeDashboard({displayName,setView,user}){
 const[data,setData]=useState({classes:[],students:0,submissions:0,assignments:[],pending:0}),[error,setError]=useState(''),[loading,setLoading]=useState(true);
 useEffect(()=>{let live=true;(async()=>{try{const classes=await loadMyClasses(user,'teacher'),ids=classes.map(c=>c.id);if(!ids.length){if(live)setData({classes:[],students:0,submissions:0,assignments:[],pending:0});return}const [rosters,assignments,requests]=await Promise.all([supabase.from('class_memberships').select('student_id').in('class_id',ids).eq('status','active'),supabase.from('assignments').select('id,title,due_at,class:classes!assignments_class_id_fkey(name,code,term,branch:branches!classes_branch_id_fkey(code),session:academic_sessions!classes_academic_session_id_fkey(name)),class_subject:class_subjects!assignments_class_subject_fk(semester,subject:subjects!class_subjects_branch_id_subject_id_fkey(name,code)),submissions(id,submitted_at)').in('class_id',ids).order('due_at',{ascending:true}),supabase.from('class_memberships').select('id',{count:'exact',head:true}).in('class_id',ids).eq('status','pending')]);if(rosters.error)throw rosters.error;if(assignments.error)throw assignments.error;if(requests.error)throw requests.error;const distinct=new Set((rosters.data||[]).map(x=>x.student_id));if(live)setData({classes,students:distinct.size,submissions:(assignments.data||[]).reduce((n,x)=>n+(x.submissions||[]).filter(s=>s.submitted_at).length,0),assignments:assignments.data||[],pending:requests.count||0})}catch(e){if(live)setError(e.message)}finally{if(live)setLoading(false)}})();return()=>{live=false}},[user?.id]);
 return <><PageHeading eyebrow="YOUR TEACHING SPACE" title={`Welcome, ${displayName.split(' ')[0]}.`} subtitle="A live view of the classes and subjects assigned by your campus admin." action={<button className="btn btn-primary" onClick={()=>setView('Attendance')}><CalendarCheck size={16}/> Take attendance</button>}/>{error&&<p className="form-error">{error}</p>}<div className="metrics-grid"><Metric icon={BookOpen} label="ACTIVE CLASSES" value={loading?'…':String(data.classes.length)} detail={`${data.students} approved students`}/><Metric icon={ClipboardCheck} label="SUBMISSIONS" value={loading?'…':String(data.submissions)} detail="Student work received" tone="violet"/><Metric icon={Users} label="JOIN REQUESTS" value={loading?'…':String(data.pending)} detail="Waiting for your review" tone="mint"/></div><div className="dashboard-columns"><section className="panel classes-panel"><PanelHeader title="Your classes" subtitle="Open a class to manage its learning materials" action="Manage classes" onAction={()=>setView('My classes')}/>{data.classes.length?data.classes.map((c,i)=><div className="class-row" key={c.id}><div className={`class-symbol class-${['blue','violet','mint'][i%3]}`}><BookOpen size={17}/></div><div className="class-details"><b>{c.name}</b><span>{c.session?.name||'Session'} · {c.branch?.code||'Branch'} · {c.term||'Class term'}</span><small>{(c.teachingSubjects||[]).map(subject=>subject.subject?.name||subject.subject?.code).filter(Boolean).join(' · ')||'Assigned class subject'}</small></div><button className="row-arrow" onClick={()=>setView('My classes')} aria-label={`Open ${c.name}`}><ArrowRight size={16}/></button></div>):<div className="empty-state"><BookOpen size={24}/><span>No classes assigned yet. Ask your campus admin to assign you to a class subject.</span></div>}<button className="add-class-row" onClick={()=>setView('My classes')}><Plus size={16}/> View my classes</button></section><section className="panel insight-panel"><PanelHeader title="Work to review" subtitle="Submissions from your assigned subjects" action="Open assignments" onAction={()=>setView('Assignments')}/>{data.assignments.slice(0,5).map(a=><div className="application-row" key={a.id}><div className="avatar avatar-soft"><ClipboardCheck size={16}/></div><div className="application-info"><b>{a.title}</b><span>{a.class?.session?.name} · {a.class?.branch?.code} · {a.class?.code} · {a.class_subject?.subject?.name||'Subject'}{a.class_subject?.semester?` · Sem ${a.class_subject.semester}`:''} · {a.submissions?.filter(s=>s.submitted_at).length||0} submitted</span></div><button className="text-action" onClick={()=>setView('Assignments')}>Review</button></div>)}{!data.assignments.length&&<p className="empty-copy">Publish an assignment under one of your assigned subjects to see work here.</p>}<button className="btn btn-secondary" onClick={()=>setView('Student reviews')}>Share monthly student feedback</button></section></div></>;
}
function TeacherProgressSummary({user}){
 const[classes,setClasses]=useState([]),[classId,setClassId]=useState(''),[busy,setBusy]=useState(false),[summary,setSummary]=useState(''),[error,setError]=useState('');
 useEffect(()=>{loadMyClasses(user,'teacher').then(rows=>{setClasses(rows);setClassId(rows[0]?.id||'')}).catch(e=>setError(e.message))},[user?.id]);
 const generate=async()=>{setBusy(true);setError('');try{const selected=classes.find(c=>c.id===classId);if(!selected)throw new Error('Choose one of your assigned classes.');const [roster,assignments,attendance]=await Promise.all([supabase.from('class_memberships').select('student_id,status').eq('class_id',classId),supabase.from('assignments').select('id,title,due_at,submissions(id,submitted_at,score)').eq('class_id',classId).order('due_at',{ascending:true}),supabase.from('attendance_sessions').select('id,session_date,state,records:attendance_records(status)').eq('class_id',classId).order('session_date',{ascending:false}).limit(30)]);for(const r of [roster,assignments,attendance])if(r.error)throw r.error;const active=(roster.data||[]).filter(x=>x.status==='active').length;const pending=(roster.data||[]).filter(x=>x.status==='pending').length;const work=(assignments.data||[]).map(a=>{const submitted=(a.submissions||[]).filter(s=>s.submitted_at).length;const scores=(a.submissions||[]).map(s=>Number(s.score)).filter(Number.isFinite);return `${a.title} | due ${a.due_at||'not set'} | submissions ${submitted}/${active} | average submitted score ${scores.length?(scores.reduce((x,y)=>x+y,0)/scores.length).toFixed(1):'not graded'}`}).join('\n')||'No assignments created';const sessions=(attendance.data||[]).filter(x=>x.state!=='suspended');const counts=sessions.flatMap(x=>x.records||[]).reduce((a,x)=>(a[x.status]=(a[x.status]||0)+1,a),{});const prompt=`Prepare a concise, supportive class progress report for the teacher. Use only these counts; identify useful follow-up actions, do not speculate about student circumstances, and do not expose student names.\nClass: ${selected.code} ${selected.name} (${selected.term||'current semester'})\nActive students: ${active}; pending join requests: ${pending}\nAssignments:\n${work}\nAttendance records in the latest ${sessions.length} held sessions (suspended days excluded): ${JSON.stringify(counts)}.\nGive a short overall summary, any clear areas to follow up, and 2 practical teaching actions.`;const {data,error}=await supabase.functions.invoke('campus-ai',{body:{action:'assistant',message:prompt}});if(error)throw error;if(data?.error)throw new Error(data.error);setSummary(data.answer)}catch(e){setError(e.message||'Could not create the progress summary.')}finally{setBusy(false)}};
 return <section className="panel notice-panel"><div className="report-spark"><Sparkles size={19}/></div><span className="eyebrow">TEACHER INSIGHT</span><h2>Class progress summary</h2><p>Get a quick read on submissions, attendance and class follow-ups.</p><div className="form-row"><label>Assigned class<select value={classId} onChange={e=>setClassId(e.target.value)}><option value="">Choose class</option>{classes.map(c=><option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}</select></label><button className="btn btn-primary" disabled={busy||!classId} onClick={generate}>{busy?'Reviewing…':summary?'Refresh summary':'Generate summary'} <Sparkles size={15}/></button></div>{error&&<p className="form-error">{error}</p>}{summary&&<div className="quiz-review"><div style={{whiteSpace:'pre-wrap'}}>{summary}</div></div>}</section>;
}
function Dashboard({role,displayName,setView,setQuizOpen,profile,user,notify}){
  if(role==='student')return <><StudentHomeDashboard displayName={displayName} setView={setView} setQuizOpen={setQuizOpen} user={user}/><StudentAIPlanner user={user}/></>;
  if(role==='teacher')return <><TeacherHomeDashboard displayName={displayName} setView={setView} user={user}/><TeacherProgressSummary user={user}/></>;
  if(role==='platform_admin')return <><PageHeading eyebrow="PLATFORM ADMINISTRATION" title={`Welcome, ${displayName.split(' ')[0]}.`} subtitle="Set up campuses and give each campus its own administrators." action={<button className="btn btn-primary" onClick={()=>setView('Campuses')}><Plus size={16}/> Manage campuses</button>}/><div className="metrics-grid"><Metric icon={Building2} label="CAMPUS NETWORK" value="Ready" detail="Create your first campus"/><Metric icon={ShieldCheck} label="ADMIN ACCESS" value="Scoped" detail="Campus-level assignments" tone="violet"/><Metric icon={Users} label="STUDENT SIGNUP" value="Campus ID" detail="Branch and session selection" tone="mint"/></div><section className="panel notice-panel"><div className="notice-illustration"><Building2 size={22}/><span/></div><span className="eyebrow">START YOUR CAMPUS NETWORK</span><h2>One campus at a time.</h2><p>Create a campus to generate its Campus ID. Then add academic sessions and assign one or more campus admins.</p><button className="btn btn-secondary" onClick={()=>setView('Campuses')}>Open campus setup <ArrowRight size={15}/></button></section></>;
  if(role==='teacher')return <><PageHeading eyebrow="MONDAY, OCTOBER 5, 2026" title={`Good morning, ${displayName.split(' ')[0]}.`} subtitle="Your classes are ready. Here’s the pulse of your campus today." action={<button className="btn btn-primary" onClick={()=>setView('My classes')}><Plus size={16}/> Create a class</button>}/><div className="metrics-grid"><Metric icon={BookOpen} label="ACTIVE CLASSES" value="03" detail="95 students enrolled"/><Metric icon={CalendarCheck} label="ATTENDANCE TODAY" value="88%" detail="2 classes recorded" tone="violet"/><Metric icon={MessageSquareText} label="STUDENT REVIEWS" value="12" detail="Monthly feedback" tone="mint"/></div><div className="dashboard-columns"><section className="panel classes-panel"><PanelHeader title="Your classes" subtitle="Pick up right where you left off" action="View all" onAction={()=>setView('My classes')}/><ClassRows/><button className="add-class-row" onClick={()=>setView('My classes')}><Plus size={16}/> Add another class</button></section><section className="panel insight-panel"><PanelHeader title="A little insight" subtitle="Your teaching pulse"/><div className="insight-graphic"><div className="insight-orbit orbit-a"/><div className="insight-orbit orbit-b"/><div className="insight-center"><Sparkles size={22}/></div><span className="orbit-dot dot-one"/><span className="orbit-dot dot-two"/></div><h3>Your students are showing up.</h3><p>Attendance is up <b>4%</b> across your classes this month. Rohan may benefit from a friendly check-in.</p><button className="text-action" onClick={()=>setView('Attendance')}>See attendance insights <ArrowRight size={15}/></button></section></div></>;
  if(role==='admin')return <AdminDashboard displayName={displayName} profile={profile} user={user} setView={setView} notify={notify}/>;
  return <><PageHeading eyebrow="MONDAY, OCTOBER 5, 2026" title={`Good morning, ${displayName.split(' ')[0]}.`} subtitle="A little progress each day adds up. Here’s your learning pulse." action={<button className="date-select"><CalendarDays size={15}/> Fall semester <ChevronDown size={14}/></button>}/><div className="welcome-banner"><div className="welcome-copy"><div className="banner-kicker"><span/> YOUR WEEKLY CHECK-IN</div><h2>You’re finding your rhythm.</h2><p>You’ve shown up, put in the work, and made this week yours. Keep going, one small step at a time.</p><div className="banner-stats"><div><b>8.7</b><span>Study score</span></div><i/><div><b>12 days</b><span>Learning streak</span></div><i/><div><b>+6%</b><span>Since last month</span></div></div></div><div className="banner-art"><div className="art-sun"/><div className="art-book"><BookOpen size={35}/></div><div className="art-star star-one">✳</div><div className="art-star star-two">✦</div><div className="art-dot dot-a"/><div className="art-dot dot-b"/></div></div><div className="metrics-grid student-metrics"><Metric icon={CalendarCheck} label="ATTENDANCE" value="82%" detail={<><span className="positive">↑ 4%</span> compared to last month</>} tone="blue"/><Metric icon={ClipboardCheck} label="TO DO" value="03" detail="One assignment due tomorrow" tone="violet"/><Metric icon={BookMarked} label="COURSE PROGRESS" value="68%" detail="Across your 3 classes" tone="mint"/></div><div className="dashboard-columns student-columns"><section className="panel learning-panel"><PanelHeader title="Pick up where you left off" subtitle="Small steps count. Keep the momentum." action="My curriculum" onAction={()=>setView('My classes')}/>{[['Data Structures','Unit 4 · Graph algorithms',72,'blue'],['Machine Learning','Unit 3 · Regression models',54,'violet'],['Operating Systems','Unit 5 · Memory management',84,'mint']].map(([name,unit,pct,tone])=><div className="course-progress" key={name}><div className={`course-mark mark-${tone}`}><BookOpen size={18}/></div><div className="course-copy"><div><b>{name}</b><span>{unit}</span></div><small>{pct}%</small><Progress value={pct} tone={tone}/></div><button className="course-check" title="Mark one study step complete" onClick={e=>{e.currentTarget.classList.toggle('checked');e.currentTarget.innerHTML=e.currentTarget.classList.contains('checked')?'✓':'+'}}><Plus size={15}/></button></div>)}</section><section className="panel focus-panel"><div className="focus-top"><div><span className="eyebrow">YOUR NEXT BEST STEP</span><h2>A short study sprint?</h2></div><div className="focus-spark"><Sparkles size={19}/></div></div><p>Your ML quiz is coming up. Review a few regression examples today, and you’ll feel much more ready.</p><div className="focus-meta"><span><Clock3 size={14}/> 25 minutes</span><span><BookOpen size={14}/> Machine Learning</span></div><button className="btn btn-primary btn-wide" onClick={()=>setView('Assignments')}>Start a study session <ArrowRight size={15}/></button><div className="focus-divider"/><div className="quiz-invite"><div className="quiz-icon"><Sparkles size={16}/></div><div><b>Ready to check what you know?</b><span>Build a quick quiz from your course material.</span></div><button onClick={()=>setQuizOpen(true)} aria-label="Generate a quiz"><ArrowRight size={17}/></button></div></section></div></>;
}
function PanelHeader({title,subtitle,action,onAction}){return <div className="panel-header"><div><h2>{title}</h2>{subtitle&&<p>{subtitle}</p>}</div>{action&&<button className="text-action" onClick={onAction}>{action}<ArrowRight size={14}/></button>}</div>}
function ClassRows(){return <div className="class-list">{demoClasses.map(c=><div className="class-row" key={c.code}><div className={`class-symbol class-${c.color}`}><BookOpen size={17}/></div><div className="class-details"><b>{c.name}</b><span>{c.code} · {c.students} students</span></div><span className="class-time">{c.time}</span><button className="row-arrow"><ArrowRight size={16}/></button></div>)}</div>}

function downloadCsv(filename,headers,rows){
  const quote=value=>`"${String(value??'').replaceAll('"','""')}"`;
  const content='\uFEFF'+[headers,...rows].map(row=>row.map(quote).join(',')).join('\r\n');
  const url=URL.createObjectURL(new Blob([content],{type:'text/csv;charset=utf-8'}));
  const link=document.createElement('a');link.href=url;link.download=filename;link.click();URL.revokeObjectURL(url);
}
function parseCsvLine(line){const cells=[];let value='',quoted=false;for(let i=0;i<line.length;i++){const char=line[i];if(char==='"'&&quoted&&line[i+1]==='"'){value+='"';i++}else if(char==='"'){quoted=!quoted}else if(char===','&&!quoted){cells.push(value.trim());value=''}else value+=char}cells.push(value.trim());return cells}

function AdminDashboard({displayName,profile,user,setView,notify}){
  const [data,setData]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(true);
  useEffect(()=>{let alive=true;(async()=>{try{
    const localDate=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);
    const since=new Date(Date.now()-30*86400000).toISOString().slice(0,10);
    const [profiles,enrollments,classes,todaySessions,historySessions,academicSessions,branches]=await Promise.all([
      supabase.from('profiles').select('id,role,account_status,full_name,email,mobile').in('role',['student','teacher']).order('full_name'),
      supabase.from('campus_enrollments').select('id,status,student:profiles!campus_enrollments_user_id_fkey(role)').eq('status','pending'),
      supabase.from('classes').select('id,name,code,branch:branches!classes_branch_id_fkey(is_active)').eq('is_archived',false).eq('branch.is_active',true),
      supabase.from('attendance_sessions').select('id,state').eq('session_date',localDate),
      supabase.from('attendance_sessions').select('id,class_id,state,session_date,class:classes(id,name,code)').gte('session_date',since).lte('session_date',localDate).order('session_date',{ascending:false}),
      supabase.from('academic_sessions').select('id,is_active'),
      supabase.from('branches').select('id,is_active'),
    ]);
    for(const result of [profiles,enrollments,classes,todaySessions,historySessions,academicSessions,branches])if(result.error)throw result.error;
    const todayIds=(todaySessions.data||[]).filter(x=>x.state!=='suspended').map(x=>x.id);
    const recentIds=(historySessions.data||[]).filter(x=>x.state!=='suspended').map(x=>x.id);
    const [todayRecords,recentRecords,pendingTeachers]=await Promise.all([
      todayIds.length?supabase.from('attendance_records').select('status').in('session_id',todayIds):Promise.resolve({data:[],error:null}),
      recentIds.length?supabase.from('attendance_records').select('student_id,status,student:profiles!attendance_records_student_id_fkey(full_name,email)').in('session_id',recentIds):Promise.resolve({data:[],error:null}),
      loadPendingTeachers(),
    ]);
    if(todayRecords.error)throw todayRecords.error;if(recentRecords.error)throw recentRecords.error;
    const students=(profiles.data||[]).filter(x=>x.role==='student'),teachers=(profiles.data||[]).filter(x=>x.role==='teacher');
    const rowsByStudent=new Map();for(const row of recentRecords.data||[]){const entry=rowsByStudent.get(row.student_id)||{student:row.student,attended:0,total:0};entry.total++;if(['present','late'].includes(row.status))entry.attended++;rowsByStudent.set(row.student_id,entry)}
    const watchlist=[...rowsByStudent.values()].filter(x=>x.total>=3).map(x=>({...x,percent:Math.round(x.attended/x.total*100)})).filter(x=>x.percent<75).sort((a,b)=>a.percent-b.percent).slice(0,5);
    const records=todayRecords.data||[];const present=records.filter(x=>['present','late'].includes(x.status)).length;
    if(alive)setData({students,teachers,pendingStudents:(enrollments.data||[]).filter(x=>x.student?.role==='student').length,pendingTeachers:pendingTeachers.length,classes:classes.data||[],sessions:todaySessions.data||[],attendance:records.length?Math.round(present/records.length*100):null,watchlist,academicSessions:academicSessions.data||[],branches:branches.data||[]});
  }catch(e){if(alive)setError(e.message||'Could not load campus overview.')}finally{if(alive)setLoading(false)}})();return()=>{alive=false}},[user?.id]);
  const campusId=profile?.campus_id||'Campus ID unavailable';
  return <><PageHeading eyebrow="CAMPUS ADMINISTRATION" title={`Welcome, ${displayName.split(' ')[0]}.`} subtitle="Live campus activity, approvals and setup progress." action={<button className="btn btn-primary" onClick={()=>setView('Campus notices')}><Plus size={16}/> Send a notice</button>}/>
    <section className="panel campus-id-card"><div><span className="eyebrow">YOUR CAMPUS ID</span><b>{campusId}</b><small>Share this ID with verified students and teachers during registration.</small></div><button className="btn btn-secondary" onClick={()=>navigator.clipboard?.writeText(campusId).then(()=>notify('Campus ID copied.'))}><FileText size={15}/> Copy ID</button></section>
    {error&&<p className="form-error">{error}</p>}
    <div className="metrics-grid"><Metric icon={GraduationCap} label="STUDENTS" value={loading?'…':String(data?.students.filter(x=>x.account_status==='active').length||0)} detail={`${data?.pendingStudents||0} registrations to review`}/><Metric icon={Users} label="TEACHERS" value={loading?'…':String(data?.teachers.filter(x=>x.account_status==='active').length||0)} detail={`${data?.pendingTeachers||0} applications to review`} tone="violet"/><Metric icon={Activity} label="TODAY'S ATTENDANCE" value={data?.attendance==null?'—':`${data.attendance}%`} detail={`${data?.sessions.filter(x=>x.state==='held').length||0} held · ${data?.sessions.filter(x=>x.state==='suspended').length||0} suspended`} tone="mint"/></div>
    <section className="panel"><PanelHeader title="Needs your attention" subtitle="Approval queues for this campus"/><div className="dashboard-columns"><button className="small-outline" onClick={()=>setView('Teachers')}><Users size={16}/> {data?.pendingTeachers||0} teacher applications · Review</button><button className="small-outline" onClick={()=>setView('Students')}><GraduationCap size={16}/> {data?.pendingStudents||0} student registrations · Review</button></div></section>
    <div className="dashboard-columns"><section className="panel"><PanelHeader title="Campus academics" subtitle="Set up batches, branch cohorts, curriculum and semesters in one place"/><div className="application-row"><div className="avatar avatar-soft"><CalendarDays size={17}/></div><div className="application-info"><b>{data?.academicSessions.filter(x=>x.is_active).length||0} active academic batches</b><span>Manage dates, linked branches and semester subjects</span></div><button className="small-outline" onClick={()=>setView('Academics')}>Manage academics</button></div><div className="application-row"><div className="avatar avatar-soft"><Building2 size={17}/></div><div className="application-info"><b>{data?.branches.filter(x=>x.is_active).length||0} active branches</b><span>{data?.classes.length||0} classes across campus</span></div><button className="small-outline" onClick={()=>setView('Academics')}>Manage branches</button></div></section>
    <section className="panel"><PanelHeader title="Attendance watchlist" subtitle="Students below 75% in the last 30 days" action="Full report" onAction={()=>setView('Attendance')}/>{!data?.watchlist.length?<p className="empty-copy">No students are below the attendance threshold in this period.</p>:data.watchlist.map((x,i)=><div className="application-row" key={x.student?.email||i}><div className="avatar avatar-soft">{(x.student?.full_name||'?').split(' ').map(n=>n[0]).join('').slice(0,2)}</div><div className="application-info"><b>{x.student?.full_name||'Student'}</b><span>{x.attended} of {x.total} recorded sessions</span></div><Tag tone="amber">{x.percent}%</Tag></div>)}</section></div>
  </>;
}

function renderView(ctx){const {role}=ctx;if(role==='platform_admin')return <PlatformAdminView {...ctx}/>;if(role==='student')return <StudentView {...ctx}/>;if(role==='teacher')return <TeacherView {...ctx}/>;return <AdminView {...ctx}/>}

async function openLearningResource(item,notify){try{const url=item.resource_url||await downloadMaterial(item.attachment_path);window.open(url,'_blank','noopener,noreferrer')}catch(e){notify(e.message)}}

function StudentClasses({user,profile,notify}){
  const [classes,setClasses]=useState(isSupabaseConfigured?[]:demoClasses),[availableClasses,setAvailableClasses]=useState([]),[requests,setRequests]=useState([]),[units,setUnits]=useState([]),[routines,setRoutines]=useState([]),[progress,setProgress]=useState({}),[classId,setClassId]=useState(''),[joinOpen,setJoinOpen]=useState(false),[busy,setBusy]=useState(false);
  const reload=async()=>{if(!isSupabaseConfigured||!user)return;try{const [active,waiting,available]=await Promise.all([loadMyClasses(user,'student'),supabase.from('class_memberships').select('status,class:classes(code,name)').eq('student_id',user.id).eq('status','pending'),loadStudentAvailableClasses(user)]);if(waiting.error)throw waiting.error;setClasses(active);setRequests(waiting.data||[]);setAvailableClasses(available);if(!available.some(row=>row.id===classId))setClassId(available.find(row=>!['active','pending'].includes(row.membership_status))?.id||'');if(active.length){const [{data:allUnits,error:uError},{data:done,error:pError},routineRows,classSubjectRows]=await Promise.all([supabase.from('syllabus_units').select('id,class_id,class_subject_id,title,description,sort_order,attachment_path,resource_url').in('class_id',active.map(c=>c.id)).order('sort_order'),supabase.from('study_progress').select('unit_id,is_complete').eq('student_id',user.id),loadClassRoutines(active.map(c=>c.id)),Promise.all(active.map(c=>loadClassSubjects(c.id)))]);if(uError)throw uError;if(pError)throw pError;const subjectById=new Map(classSubjectRows.flat().map(subject=>[subject.id,subject])),classById=new Map(active.map(c=>[c.id,c]));setUnits((allUnits||[]).map(unit=>({...unit,class:classById.get(unit.class_id),class_subject:subjectById.get(unit.class_subject_id)||null})));setRoutines(routineRows||[]);setProgress(Object.fromEntries((done||[]).map(x=>[x.unit_id,x.is_complete])))}}catch(error){notify(error.message)}};
  useEffect(()=>{reload()},[user?.id]);
  const join=async e=>{e.preventDefault();setBusy(true);try{await requestClassEnrollment(classId,user,profile?.enrollment?.college_registration_number||profile?.college_registration_number||profile?.campus_id);notify('Request sent for the class in your selected session and branch. A teacher or campus admin must approve it.');await reload()}catch(error){notify(error.message)}finally{setBusy(false)}};
  const toggle=async unit=>{const next=!progress[unit.id];setProgress(p=>({...p,[unit.id]:next}));try{await saveStudyProgress(unit.id,user.id,next)}catch(e){setProgress(p=>({...p,[unit.id]:!next}));notify(e.message)}};
  return <><PageHeading eyebrow="YOUR LEARNING PATH" title="My classes" subtitle="Your campus ID determines the session and branch. Choose a class from that academic batch to request approval." action={<button className="btn btn-primary" onClick={()=>setJoinOpen(!joinOpen)}><Plus size={16}/> Request class access</button>}/>{joinOpen&&<section className="panel join-class-panel"><div><b>Classes in your selected session and branch</b><span>{profile?.enrollment?.session?.name||'Selected session'} · {profile?.enrollment?.branch?.code||profile?.enrollment?.branch?.name||'Selected branch'}</span></div><form onSubmit={join}><select value={classId} onChange={e=>setClassId(e.target.value)} required><option value="">Choose a class / batch</option>{availableClasses.map(row=><option key={row.id} value={row.id}>{row.code} · {row.name} · {row.term||'Current term'}{row.membership_status==='pending'?' · Pending approval':row.membership_status==='active'?' · Joined':''}</option>)}</select><button className="btn btn-primary" disabled={busy||!classId||['active','pending'].includes(availableClasses.find(row=>row.id===classId)?.membership_status)}>{busy?'Sending request…':'Request to join'}</button></form></section>}{requests.length>0&&<section className="pending-requests"><Clock3 size={15}/><span>Waiting for approval:</span>{requests.map(x=><Tag key={x.class?.code} tone="amber">{x.class?.code} · {x.class?.name}</Tag>)}</section>}{!classes.length?<section className="panel empty-state"><BookOpen size={27}/><b>{isSupabaseConfigured?'No approved class yet':'Demo classes'}</b><span>{isSupabaseConfigured?'Choose a class in your selected session and branch and request access. A teacher or campus admin will review it.':'Connect Supabase to see your campus classes.'}</span></section>:<div className="class-cards">{classes.map((c,i)=><article className="class-card" key={c.id||c.code}><div className={`class-cover cover-${c.color||['blue','violet','mint'][i%3]}`}><span>{c.code}</span><BookOpen size={26}/></div><div className="class-card-body"><span className="eyebrow">{c.session?.name||'ACADEMIC SESSION'} · {c.branch?.code||'BRANCH'} · {c.term||'CURRENT SEMESTER'}</span><h2>{c.name}</h2><p>{c.branch?.name||c.department||'Campus branch'}{c.course_level?` · ${c.course_level}`:''}</p><div className="class-card-progress"><span>Class code</span><b>{c.code}</b></div></div></article>)}</div>}{routines.length>0&&<section className="panel table-panel"><PanelHeader title="Weekly class routine" subtitle="Your selected batch and branch schedule by subject."/><DataTable headers={['DAY','TIME','CLASS','SUBJECT · SEMESTER','ROOM']} rows={routines.map(r=>[['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][r.weekday],`${r.starts_at.slice(0,5)}–${r.ends_at.slice(0,5)}`,`${r.class?.code||''} · ${r.class?.name||''}`,`${r.class_subject?.subject?.name||'Class session'}${r.class_subject?.semester?` · Sem ${r.class_subject.semester}`:''}`,r.room||'—'])}/></section>}{units.length>0&&<section className="panel syllabus-panel"><PanelHeader title="My curriculum" subtitle="Check off study sections as you complete them."/>{units.map(x=><label className="syllabus-unit" key={x.id}><input type="checkbox" checked={Boolean(progress[x.id])} onChange={()=>toggle(x)}/><div className={`unit-number ${progress[x.id]?'unit-done':''}`}>{progress[x.id]?<Check size={15}/>:x.sort_order}</div><div className="unit-copy"><b>{x.class?.code} · {x.class_subject?.subject?.name||'Class syllabus'} · {x.title}</b><span>{x.description}</span></div>{(x.attachment_path||x.resource_url)&&<button type="button" className="text-action" onClick={e=>{e.preventDefault();openLearningResource(x,notify)}}><ArrowDownToLine size={14}/> Open resource</button>}</label>)}</section>}</>;
}

function TeacherClasses({user,notify,setView}){
  const [classes,setClasses]=useState(isSupabaseConfigured?[]:demoClasses),[pending,setPending]=useState([]),[error,setError]=useState(''),[refreshing,setRefreshing]=useState(false),[busy,setBusy]=useState('');
  const reload=async({quiet=false}={})=>{if(!isSupabaseConfigured||!user){if(!quiet){setError('Supabase session is not ready. Sign in again and retry.');notify('Unable to refresh: Supabase session is not ready.')}return}setRefreshing(true);setError('');try{const mine=await loadMyClasses(user,'teacher');setClasses(mine);if(!mine.length){setPending([]);if(!quiet)notify('Refreshed. No classes are assigned to this teacher account yet.');return}setPending(await loadPendingClassMemberships(mine.map(c=>c.id)));if(!quiet)notify(`Classes refreshed · ${mine.length} class${mine.length===1?'':'es'} found.`)}catch(err){setError(err.message);if(!quiet)notify(`Could not refresh classes: ${err.message}`)}finally{setRefreshing(false)}};useEffect(()=>{reload({quiet:true})},[user?.id]);
  const decide=async(x,approved)=>{setBusy(x.student_id);setError('');try{await reviewMembership(x.class_id,x.student_id,user.id,approved);notify(approved?'Student added to the class.':'Class request declined.');await reload({quiet:true})}catch(e){setError(e.message)}finally{setBusy('')}};
  const takeAttendance=c=>{localStorage.setItem('mc-attendance-class',c.id);setView('Attendance')};
  return <><PageHeading eyebrow="YOUR TEACHING SPACE" title="My classes" subtitle="Classes and subjects assigned by your campus admin. Attendance, roster, notices and learning content stay tied to this session and batch." action={<button type="button" className="btn btn-secondary" disabled={refreshing} onClick={()=>reload()}>{refreshing?"Refreshing…":"Refresh classes"}</button>}/>{pending.length>0&&<section className="panel table-panel"><PanelHeader title="Student join requests" subtitle="Approve only students who belong in the requested class."/><DataTable headers={['STUDENT','REGISTRATION · ROLL','SESSION · BRANCH · CLASS','ACTION']} rows={pending.map(x=>[<div><b>{x.student?.full_name||'Student'}</b><br/><small>{x.student?.email||''} · {x.student?.mobile||'No phone'}</small></div>,<div><b>{x.registration_number||'—'}</b><br/><small>Roll: {x.roll_number||'—'}</small></div>,[x.class?.session?.name,x.class?.branch?.code,x.class?.code,x.class?.name,x.class?.term].filter(Boolean).join(' · '),<div className="class-actions"><button className="btn btn-primary btn-small" disabled={busy===x.student_id} onClick={()=>decide(x,true)}>Approve</button><button className="small-outline" disabled={busy===x.student_id} onClick={()=>decide(x,false)}>Decline</button></div>])}/></section>}{error&&<p className="form-error">{error}</p>}{classes.length?<div className="class-cards">{classes.map((c,i)=><article className="class-card" key={c.id||c.code}><div className={`class-cover cover-${c.color||['blue','violet','mint'][i%3]}`}><span>{c.code}</span><Users size={24}/></div><div className="class-card-body"><span className="eyebrow">{c.session?.name||'SESSION'} · {c.branch?.code||'BRANCH'} · {c.term||'CURRENT SEMESTER'}</span><h2>{c.name}</h2><p>{c.branch?.name||c.department||'Campus branch'} · {c.course_level||'Class batch'}</p><div className="teacher-subject-chips">{(c.teachingSubjects||[]).map(subject=><Tag key={subject.id} tone="blue">{subject.subject?.code||subject.subject?.name||'Subject'} · Sem {subject.semester||'—'}</Tag>)}</div><div className="class-actions"><span className="tag tag-blue">{c.code}</span><button className="btn btn-primary btn-small" onClick={()=>takeAttendance(c)}><CalendarCheck size={15}/> Take attendance</button></div></div></article>)}</div>:<section className="panel empty-state"><BookOpen size={27}/><b>No classes assigned yet</b><span>Ask your campus admin to assign you to the exact class subject; your class, roster, attendance, content and approvals will appear here.</span></section>}</>;
}

function TeacherAttendance({user,notify}){
  const [classes,setClasses]=useState(isSupabaseConfigured?[]:demoClasses);
  const [classId,setClassId]=useState(()=>localStorage.getItem('mc-attendance-class')||'');
  const [date,setDate]=useState(localCalendarDate());
  const [students,setStudents]=useState(isSupabaseConfigured?[]:demoStudents.map((x,i)=>({student_id:`demo-${i}`,registration_number:`MC2026${124+i}`,roll_number:`${124+i}`,student:{full_name:x.name,campus_id:`MC2026${124+i}`},status:'present',attendance:x.attendance})));
  const [marks,setMarks]=useState({}),[suspended,setSuspended]=useState(false),[daySession,setDaySession]=useState(null);
  const [busy,setBusy]=useState(false),[loading,setLoading]=useState(false),[error,setError]=useState(''),[refreshVersion,setRefreshVersion]=useState(0);
  useEffect(()=>{
    if(!isSupabaseConfigured||!user)return;
    loadMyClasses(user,'teacher').then(list=>{
      setClasses(list);
      const remembered=localStorage.getItem('mc-attendance-class');
      setClassId(current=>list.some(c=>c.id===current)?current:list.some(c=>c.id===remembered)?remembered:list[0]?.id||'');
    }).catch(err=>setError(err.message));
  },[user?.id]);
  useEffect(()=>{if(classId)localStorage.setItem('mc-attendance-class',classId)},[classId]);
  useEffect(()=>{
    if(!isSupabaseConfigured||!classId){setStudents([]);setMarks({});setDaySession(null);setSuspended(false);setLoading(false);return}
    let live=true;
    setError('');setLoading(true);setStudents([]);setMarks({});setDaySession(null);setSuspended(false);
    (async()=>{
      try{
        const [roster,day,history]=await Promise.all([
          loadClassRoster(classId),
          loadSessionAttendance(classId,date),
          supabase.from('attendance_sessions').select('id,state,session_date').eq('class_id',classId).lte('session_date',date)
        ]);
        if(history.error)throw history.error;
        const held=(history.data||[]).filter(x=>x.state!=='suspended');
        const {data:records,error:recordsError}=held.length
          ?await supabase.from('attendance_records').select('session_id,student_id,status').in('session_id',held.map(x=>x.id))
          :{data:[],error:null};
        if(recordsError)throw recordsError;
        if(!live)return;
        const rosterForDate=roster.filter(student=>!student.member_since||student.member_since.slice(0,10)<=date);
        const recordsByStudent=new Map();
        for(const record of records||[]){const list=recordsByStudent.get(record.student_id)||[];list.push(record);recordsByStudent.set(record.student_id,list)}
        const stats=Object.fromEntries(rosterForDate.map(student=>{
          const joined=(student.member_since||'').slice(0,10);
          const eligible=held.filter(session=>!joined||session.session_date>=joined);
          const eligibleIds=new Set(eligible.map(session=>session.id));
          const mine=(recordsByStudent.get(student.student_id)||[]).filter(record=>eligibleIds.has(record.session_id));
          const present=mine.filter(record=>record.status==='present'||record.status==='late').length;
          const excused=mine.filter(record=>record.status==='excused').length;
          const denominator=eligible.length-excused;
          return [student.student_id,denominator>0?Math.round(present/denominator*100):null];
        }));
        setStudents(rosterForDate.map(student=>({
          student_id:student.student_id,
          registration_number:student.registration_number,
          roll_number:student.roll_number,
          student:student.student,
          status:'present',
          attendance:stats[student.student_id]
        })));
        setMarks(Object.fromEntries(day.records.map(record=>[record.student_id,record.status])));
        setDaySession(day.session);
        setSuspended(day.session?.state==='suspended');
      }catch(err){if(live)setError(err.message)}finally{if(live)setLoading(false)}
    })();
    return()=>{live=false};
  },[classId,date,refreshVersion]);
  const statusFor=student=>marks[student.student_id]||'absent';
  const save=async()=>{
    if(loading)return;
    if(!isSupabaseConfigured||!classId){notify('Connect Supabase and create a class before saving attendance.');return}
    setBusy(true);setError('');
    try{
      await saveClassAttendance({classId,date,teacherId:user.id,rows:students.map(student=>({student_id:student.student_id,status:statusFor(student)})),suspended,note:suspended?'Class suspended / holiday':null});
      notify(suspended?'Class marked suspended. Students will not count as absent.':'Attendance saved successfully.');
      setRefreshVersion(value=>value+1);
    }catch(err){setError(err.message)}finally{setBusy(false)}
  };
  const aiReview=async()=>{
    if(!isSupabaseConfigured||!user){notify('Sign in and connect Supabase to generate an AI attendance review.');return}
    setBusy(true);
    try{
      const counts=students.reduce((total,student)=>(total[statusFor(student)]=(total[statusFor(student)]||0)+1,total),{});
      const percentages=students.map(student=>`${student.student?.full_name}: ${student.attendance===null||student.attendance===undefined?'no history':`${student.attendance}%`}`).join('; ');
      const summary=`Review attendance for class ${classes.find(c=>c.id===classId)?.name||'selected class'}. Date: ${date}. ${students.length} enrolled, ${counts.present||0} present, ${counts.absent||0} absent, ${counts.late||0} late, ${counts.excused||0} excused. Individual recorded attendance percentages (suspended and excused sessions excluded): ${percentages}. Give a brief supportive class summary and flag anyone below 75% for follow-up. Do not infer reasons for absences.`;
      const {data,error}=await supabase.functions.invoke('campus-ai',{body:{action:'assistant',message:summary}});
      if(error)throw error;if(data?.error)throw new Error(data.error);notify(data.answer);
    }catch(err){setError(err.message)}finally{setBusy(false)}
  };
  const printReport=()=>window.print();
  const shiftDate=days=>{const next=new Date(`${date}T12:00:00`);next.setDate(next.getDate()+days);setDate(localCalendarDate(next))};
  const attendanceDateBounds=date<=localCalendarDate();
  const presentCount=students.filter(student=>['present','late'].includes(statusFor(student))).length;
  return <>
    <PageHeading eyebrow="DAILY CLASS REGISTER" title="Take attendance" subtitle="Choose an assigned class and date. Registration numbers stay in order; suspended days do not count." action={<button className="btn btn-secondary" onClick={printReport}><ArrowDownToLine size={16}/> Print / save PDF</button>}/>
    <section className="panel attendance-panel">
      <div className="attendance-controls">
        <label>Assigned class<select value={classId} onChange={e=>setClassId(e.target.value)}><option value="">Choose a class</option>{classes.map(c=><option key={c.id||c.code} value={c.id||''}>{c.code} · {c.name}</option>)}</select></label>
        <div className="attendance-date-nav">
          <button type="button" className="icon-btn" aria-label="Previous day" onClick={()=>shiftDate(-1)}><ChevronLeft size={18}/></button>
          <label>Date<input type="date" max={localCalendarDate()} value={date} onChange={e=>setDate(e.target.value)}/></label>
          <button type="button" className="icon-btn" aria-label="Next day" disabled={date>=localCalendarDate()} onClick={()=>shiftDate(1)}><ChevronRight size={18}/></button>
          <button type="button" className="small-outline" disabled={date===localCalendarDate()} onClick={()=>setDate(localCalendarDate())}>Today</button>
        </div>
        <button type="button" className={`holiday-toggle ${suspended?'holiday-active':''}`} disabled={!classId||!attendanceDateBounds} onClick={()=>setSuspended(value=>!value)}><CalendarDays size={16}/>{suspended?'Class suspended':'Mark as holiday'}</button>
      </div>
      {daySession&&<p className="form-note">{daySession.state==='suspended'?'This date is marked as a holiday; it is excluded from attendance percentages.':'Attendance already saved for this date. You can review or update it.'}</p>}
      {loading?<div className="empty-state"><CalendarCheck size={24}/><b>Loading class register…</b><span>Fetching the selected class, date and enrollment list.</span></div>:!classId?<div className="empty-state"><BookOpen size={24}/><b>No assigned class selected</b><span>Assign a teacher to a class, then choose it here to take attendance.</span></div>:suspended?
        <div className="suspended-state"><CalendarDays size={25}/><b>No attendance needed on this date</b><span>Save the suspended day so students are not counted absent.</span></div>
      :<>
        <div className="attendance-summary"><span><b>{students.length}</b> active students</span><span><b>{presentCount}</b> present</span><span className="attendance-progress"><Progress value={students.length?Math.round(100*presentCount/students.length):0}/></span><button type="button" className="text-action" disabled={!attendanceDateBounds} onClick={()=>setMarks(Object.fromEntries(students.map(student=>[student.student_id,'present'])))}><Check size={15}/> Mark all present</button></div>
        <div className="roster-table"><DataTable headers={['STUDENT','REGISTRATION · ROLL','OVERALL','TODAY']} rows={students.map(student=>[
          <div className="roster-person"><span className="avatar avatar-soft">{(student.student?.full_name||'').split(' ').map(n=>n[0]).join('')}</span><div><b>{student.student?.full_name||'Student'}</b><small>{student.student?.mobile||student.student?.email||''}{student.student?.gender?` · ${student.student.gender}`:''}</small>{student.student?.address&&<small>{student.student.address}</small>}</div></div>,
          <div className="student-id-cell"><b>{student.registration_number||'—'}</b><small>Roll: {student.roll_number||'—'}</small></div>,
          <span className={student.attendance!==null&&student.attendance!==undefined&&student.attendance<75?'attendance-low':'attendance-ok'}>{student.attendance===null||student.attendance===undefined?'—':`${student.attendance}%`}</span>,
          <div className="attendance-mark">
            <button type="button" className={`attendance-choice present-choice ${['present','late'].includes(statusFor(student))?'selected':''}`} aria-pressed={['present','late'].includes(statusFor(student))} disabled={!attendanceDateBounds} onClick={()=>setMarks(old=>({...old,[student.student_id]:'present'}))}><CheckCircle2 size={20}/><span>Present</span></button>
            <button type="button" className={`attendance-choice absent-choice ${statusFor(student)==='absent'?'selected':''}`} aria-pressed={statusFor(student)==='absent'} disabled={!attendanceDateBounds} onClick={()=>setMarks(old=>({...old,[student.student_id]:'absent'}))}><X size={20}/><span>Absent</span></button>
            <select aria-label={`Other status for ${student.student?.full_name||'student'}`} disabled={!attendanceDateBounds} value={statusFor(student)==='late'||statusFor(student)==='excused'?statusFor(student):'standard'} onChange={e=>setMarks(old=>({...old,[student.student_id]:e.target.value==='standard'?'absent':e.target.value}))}><option value="standard">Other…</option><option value="late">Late</option><option value="excused">Excused</option></select>
          </div>
        ])}/></div>
        <div className="attendance-footer"><span>{error||(daySession?'Reviewing the saved register for this date.':'Set each student’s status, then save this register.')}</span><button className="btn btn-primary" disabled={busy||loading||!classId||!attendanceDateBounds} onClick={save}><Check size={16}/>{busy?'Saving…':'Save attendance'}</button></div>
      </>}
    </section>
    <section className="ai-report-banner"><div className="report-spark"><Sparkles size={19}/></div><div><b>Review class attendance</b><span>Campus Buddy checks session counts and flags students who may need support.</span></div><button className="btn btn-secondary" disabled={busy||!classId} onClick={aiReview}>Review with AI <ArrowRight size={15}/></button></section>
  </>;
}
function StudentAttendance({user,notify}){
  const [records,setRecords]=useState([]),[loading,setLoading]=useState(true),[error,setError]=useState('');
  useEffect(()=>{if(!isSupabaseConfigured||!user){setLoading(false);return}loadStudentAttendance(user.id).then(setRecords).catch(e=>setError(e.message)).finally(()=>setLoading(false))},[user?.id]);
  const heldRecords=records.filter(x=>x.session?.state!=='suspended');
  const present=heldRecords.filter(x=>x.status==='present'||x.status==='late').length,percentage=heldRecords.length?Math.round(present/heldRecords.length*100):0;
  const rows=isSupabaseConfigured?records.map(x=>[new Date(x.session?.session_date+'T00:00:00').toLocaleDateString('en-IN',{day:'2-digit',month:'short',year:'numeric'}),x.session?.class?.name||'Class',x.session?.class?.code||'—',x.session?.state==='suspended'?<Tag tone="gray">Suspended</Tag>:<Tag tone={x.status==='present'?'green':x.status==='late'?'amber':'gray'}>{x.status}</Tag>]):[['Oct 05','Data Structures','CS301','Present'],['Oct 02','Machine Learning','CS408','Present'],['Oct 01','Operating Systems','CS220','Absent']];
  return <><PageHeading eyebrow="SHOWING UP MATTERS" title="My attendance" subtitle="See how you’re doing across all your classes." action={<button className="btn btn-secondary" onClick={()=>window.print()}><ArrowDownToLine size={15}/> Print / save PDF</button>}/><div className="metrics-grid"><Metric icon={CalendarCheck} label="OVERALL ATTENDANCE" value={`${isSupabaseConfigured?percentage:82}%`} detail="Present and late sessions count"/><Metric icon={CheckCircle2} label="RECORDED SESSIONS" value={isSupabaseConfigured?records.length:'18 / 21'} detail="Suspended days are excluded" tone="mint"/><Metric icon={Activity} label="CLASSES TO WATCH" value={isSupabaseConfigured&&percentage<75?'Review':'—'} detail={error||'Your teacher can help you stay on track'} tone="violet"/></div><section className="panel table-panel"><PanelHeader title="Recent classes" subtitle={loading?'Loading from campus records…':'Your attendance history'} action="Print / save PDF" onAction={()=>window.print()}/>{error&&<p className="form-error">{error}</p>}<DataTable headers={['DATE','CLASS','CODE','STATUS']} rows={rows}/></section></>;
}

function StudentAssignments({user,notify}){
  const [classes,setClasses]=useState([]),[items,setItems]=useState([]),[files,setFiles]=useState({}),[loading,setLoading]=useState(true),[error,setError]=useState('');
  const reload=async()=>{try{const cls=await loadMyClasses(user,'student');setClasses(cls);const assignments=await loadStudentAssignments(cls.map(c=>c.id));setItems(assignments)}catch(e){setError(e.message)}finally{setLoading(false)}};
  useEffect(()=>{if(isSupabaseConfigured&&user)reload();else setLoading(false)},[user?.id]);
  const submit=async(item)=>{try{await saveSubmission(user,item.id,files[item.id]);notify('Assignment submitted.');await reload()}catch(e){notify(e.message)}};
  const openResource=async(path,url)=>{try{if(url){window.open(url,'_blank','noopener,noreferrer');return}if(path){window.open(await downloadMaterial(path),'_blank','noopener,noreferrer')}}catch(e){notify(e.message)}};
  const rows=isSupabaseConfigured?items.map(a=>{const due=a.due_at?new Date(a.due_at).toLocaleString('en-IN',{day:'2-digit',month:'short'}):'No due date';const submission=a.submissions?.[0];const overdue=a.due_at&&new Date(a.due_at)<new Date()&&!submission?.submitted_at;const cohort=[a.class?.session?.name,a.class?.branch?.code,a.class?.code||a.class?.name,a.class_subject?.subject?.name,a.class_subject?.semester?`Sem ${a.class_subject.semester}`:null].filter(Boolean).join(' · ');return [<div><b>{a.title}</b><small className="table-sub">{a.description||''}</small>{(a.attachment_path||a.resource_url)&&<button className="text-action" onClick={()=>openResource(a.attachment_path,a.resource_url)}><ArrowDownToLine size={14}/> Open teacher resource</button>}{submission?.teacher_feedback&&<small className="table-sub">Teacher: {submission.teacher_feedback}</small>}</div>,cohort||'Class',due,submission?.submitted_at?<div><Tag tone={submission.score==null?'blue':'green'}>{submission.score==null?'Submitted':`Score ${submission.score}${a.max_score?` / ${a.max_score}`:''}`}</Tag><small className="table-sub">{new Date(submission.submitted_at).toLocaleDateString('en-IN')}</small></div>:<div className="submit-file"><Tag tone={overdue?'amber':'gray'}>{overdue?'Overdue':'Not submitted'}</Tag><input type="file" accept=".pdf,.csv,application/pdf,text/csv,application/vnd.ms-excel" aria-label={`Choose a PDF or CSV file for ${a.title}`} onChange={e=>setFiles({...files,[a.id]:e.target.files?.[0]})}/><button className="text-action" onClick={()=>submit(a)}>Submit <ArrowRight size={13}/></button></div>] }):[['Process Scheduler Simulation','Operating Systems','Tomorrow','Due soon'],['Linear Regression Notebook','Machine Learning','Oct 10','In progress'],['AVL Tree Implementation','Data Structures','Oct 15','Not started']];
  return <><PageHeading eyebrow="MAKE TIME FOR WHAT MATTERS" title="Assignments" subtitle="A clear view of what’s due and what you’ve already done."/><div className="assignment-summary"><div><span className="assignment-number">{isSupabaseConfigured?items.filter(x=>!x.submissions?.[0]?.submitted_at).length:'03'}</span><span>To finish</span></div><div><span className="assignment-number">{isSupabaseConfigured?items.filter(x=>x.due_at&&new Date(x.due_at)<new Date(Date.now()+7*864e5)&&!x.submissions?.[0]?.submitted_at).length:'01'}</span><span>Due this week</span></div><div><span className="assignment-number">{isSupabaseConfigured?items.filter(x=>x.submissions?.[0]?.submitted_at).length:'08'}</span><span>Submitted</span></div></div><section className="panel table-panel"><PanelHeader title="Your assignments" subtitle={loading?'Loading…':'Classwork and due dates'}/>{error&&<p className="form-error">{error}</p>}{isSupabaseConfigured&&!loading&&!items.length?<div className="empty-state"><ClipboardCheck size={24}/><b>No assignments yet</b><span>New work from your teachers will appear here.</span></div>:<DataTable headers={['ASSIGNMENT','SESSION · BRANCH · CLASS · SUBJECT','DUE DATE','YOUR SUBMISSION']} rows={rows}/>}</section></>;
}

function StudentLibrary({user,notify}){
  const [classes,setClasses]=useState([]),[items,setItems]=useState([]),[error,setError]=useState('');
  useEffect(()=>{if(!isSupabaseConfigured||!user)return;loadMyClasses(user,'student').then(async cls=>{setClasses(cls);setItems(await loadClassMaterials(cls.map(c=>c.id)))}).catch(e=>setError(e.message))},[user?.id]);
  const download=async item=>{try{const url=item.resource_url||await downloadMaterial(item.storage_path);window.open(url,'_blank','noopener,noreferrer')}catch(e){notify(e.message)}};
  const rows=isSupabaseConfigured?items.map(x=>[<div><b>{x.title}</b><small className="table-sub">{x.description||''}</small><small className="table-sub">{x.class_subject?.subject?.name||'Class resource'}{x.class_subject?.semester?` · Semester ${x.class_subject.semester}`:''}</small></div>,[x.class?.session?.name,x.class?.branch?.code,x.class?.code||x.class?.name].filter(Boolean).join(' · ')||'Class',x.mime_type|| (x.resource_url?'Link':'Resource'),<button className="text-action" onClick={()=>download(x)}><ArrowDownToLine size={14}/> {x.resource_url?'Open link':'Open file'}</button>]):[['Graph Theory: a visual guide','Data Structures','PDF · 2.4 MB','PDF'],['Neural Networks Fundamentals','Machine Learning','Video · 42 min','PLAY'],['OS Memory Management','Operating Systems','Slides · 3.8 MB','PPT']];
  return <><PageHeading eyebrow="A GOOD PLACE TO START" title="Study library" subtitle="Notes and resources, shared by your teachers."/><section className="panel table-panel">{error&&<p className="form-error">{error}</p>}{isSupabaseConfigured&&!items.length?<div className="empty-state"><BookMarked size={24}/><b>Your library is ready for its first resource</b><span>Study notes your teacher shares will show here.</span></div>:<DataTable headers={['MATERIAL','CLASS','TYPE','OPEN']} rows={rows}/>}</section><section className="panel material-callout"><div className="callout-icon"><Sparkles size={19}/></div><div><b>Turn class notes into a practice quiz</b><span>Ask your teacher to add source notes to course material.</span></div></section></>;
}

function StudentReviews({user,notify}){
  const [teachers,setTeachers]=useState([]),[selected,setSelected]=useState(''),[rating,setRating]=useState(5),[body,setBody]=useState(''),[reviews,setReviews]=useState([]),[error,setError]=useState('');
  const load=async()=>{
    try{
      const cls=await loadMyClasses(user,'student');
      if(!cls.length){setTeachers([]);setReviews([]);return}
      const ids=cls.map(c=>c.id);
      const [teacherRows,feedbackResult]=await Promise.all([
        supabase.from('class_teachers').select('class_id,teacher_id,teacher:profiles!class_teachers_teacher_id_fkey(id,full_name),class:classes!class_teachers_class_id_fkey(name,code)').in('class_id',ids),
        supabase.from('reviews').select('id,rating,body,review_month,reviewer:profiles!reviews_reviewer_id_fkey(full_name),class:classes(name)').eq('reviewer_id',user.id).order('created_at',{ascending:false})
      ]);
      if(teacherRows.error)throw teacherRows.error;if(feedbackResult.error)throw feedbackResult.error;
      const unique=new Map((teacherRows.data||[]).map(x=>[x.class_id+':'+x.teacher_id,x]));
      const classTeachers=[...unique.values()];
      setTeachers(classTeachers);setSelected(current=>classTeachers.some(x=>x.teacher_id===current)?current:classTeachers[0]?.teacher_id||'');setReviews(feedbackResult.data||[]);
    }catch(e){setError(e.message)}
  };
  useEffect(()=>{if(isSupabaseConfigured&&user)load()},[user?.id]);
  const submit=async e=>{e.preventDefault();const item=teachers.find(x=>x.teacher_id===selected);if(!item)return notify('Join a class before reviewing a teacher.');try{await submitReview(user,{classId:item.class_id,subjectId:item.teacher_id,rating,body,reviewerRole:'student'});setBody('');notify('Your monthly teacher review was saved.');await load()}catch(e){setError(e.message)}};
  return <><PageHeading eyebrow="GOOD FEEDBACK GOES BOTH WAYS" title="Teacher reviews" subtitle="Share monthly feedback and see the notes your teachers share with you."/><section className="panel review-form"><span className="eyebrow">MONTHLY CHECK-IN</span><h2>How has class felt this month?</h2><p>Your feedback helps your teacher understand what supports your learning.</p><form onSubmit={submit}><div className="form-row"><label>Teacher<select value={selected} onChange={e=>setSelected(e.target.value)} disabled={!teachers.length}><option value="">{teachers.length?'Choose your teacher':'No class teachers available'}</option>{teachers.map(t=><option key={t.class_id+':'+t.teacher_id} value={t.teacher_id}>{t.teacher?.full_name} · {t.class?.name}</option>)}</select></label><label>Your rating<select value={rating} onChange={e=>setRating(Number(e.target.value))}><option value="5">★★★★★ · Excellent</option><option value="4">★★★★☆ · Very good</option><option value="3">★★★☆☆ · Good</option><option value="2">★★☆☆☆ · Could improve</option><option value="1">★☆☆☆☆ · Needs attention</option></select></label></div><label>Your feedback<textarea value={body} onChange={e=>setBody(e.target.value)} rows="3" required placeholder="What is helping you learn? What would make class better?"/></label>{error&&<p className="form-error">{error}</p>}<button className="btn btn-primary" disabled={!selected||!body.trim()}>Send monthly review</button></form></section><section className="panel table-panel"><PanelHeader title="Reviews from your teachers" subtitle="Private feedback linked to your classes."/>{reviews.length?<DataTable headers={['CLASS','TEACHER','RATING','MONTH','FEEDBACK']} rows={reviews.map(r=>[r.class?.name||'Class',r.reviewer?.full_name||'Teacher',`${r.rating} / 5`,new Date(r.review_month).toLocaleDateString('en-IN',{month:'long',year:'numeric'}),r.body])}/>:<p className="empty-copy">Your teacher reviews will appear here.</p>}</section></>;
}

function TeacherReviews({user,notify}){const[classes,setClasses]=useState([]),[classId,setClassId]=useState(''),[students,setStudents]=useState([]),[error,setError]=useState(''),[busy,setBusy]=useState(false);useEffect(()=>{loadMyClasses(user,'teacher').then(c=>{setClasses(c);setClassId(c[0]?.id||'')}).catch(e=>setError(e.message))},[user?.id]);useEffect(()=>{if(classId)loadClassRoster(classId).then(setStudents).catch(e=>setError(e.message))},[classId]);const save=async e=>{e.preventDefault();setBusy(true);const form=e.currentTarget,f=new FormData(form);try{await submitReview(user,{classId,subjectId:f.get('student_id'),rating:f.get('rating'),body:f.get('body'),reviewerRole:'teacher'});notify('Monthly student feedback saved.');form.reset()}catch(e){setError(e.message)}finally{setBusy(false)}};return <><PageHeading eyebrow="NOTICE THE EFFORT" title="Student reviews" subtitle="Recognise progress with thoughtful monthly feedback."/><section className="panel"><label>Class<select value={classId} onChange={e=>setClassId(e.target.value)}>{classes.map(c=><option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}</select></label><form className="notice-compose" onSubmit={save}><div className="form-row"><label>Student<select name="student_id" required>{students.map(s=><option key={s.student_id} value={s.student_id}>{s.student?.full_name}</option>)}</select></label><label>Rating<select name="rating"><option value="5">5 · Excellent</option><option value="4">4 · Very good</option><option value="3">3 · Good</option><option value="2">2 · Needs support</option><option value="1">1 · Urgent support</option></select></label></div><label>Feedback<textarea name="body" rows="3" required/></label>{error&&<p className="form-error">{error}</p>}<button className="btn btn-primary" disabled={busy||!students.length}>Save monthly review</button></form></section></>}

function StudentCalendar({user}){
 const [events,setEvents]=useState([]),[notices,setNotices]=useState([]),[error,setError]=useState(''),[loading,setLoading]=useState(true);
 useEffect(()=>{let live=true;(async()=>{try{const {data:enrollment,error:enrollmentError}=await supabase.from('campus_enrollments').select('campus_id').eq('user_id',user.id).eq('status','active').maybeSingle();if(enrollmentError)throw enrollmentError;if(!enrollment){if(live){setEvents([]);setNotices([])}return}
 const [eventResult,noticeResult]=await Promise.all([supabase.from('events').select('id,title,description,starts_at,ends_at,location').eq('campus_id',enrollment.campus_id).gte('starts_at',new Date().toISOString()).order('starts_at').limit(100),supabase.from('notices').select('id,title,body,audience_role,published_at,expires_at').eq('campus_id',enrollment.campus_id).order('published_at',{ascending:false}).limit(100)]);if(eventResult.error)throw eventResult.error;if(noticeResult.error)throw noticeResult.error;if(live){setEvents(eventResult.data||[]);setNotices(noticeResult.data||[])}}
 catch(e){if(live)setError(e.message)}finally{if(live)setLoading(false)}})();return()=>{live=false}},[user?.id]);
 return <><PageHeading eyebrow="WHAT’S HAPPENING" title="Calendar & notices" subtitle="Campus events and announcements shared with you."/>{error&&<p className="form-error">{error}</p>}<div className="dashboard-columns"><section className="panel"><PanelHeader title="Coming up" subtitle={loading?'Loading campus schedule…':events.length+' upcoming event'+(events.length===1?'':'s')}/>{events.length?events.map(event=><div className="event-row" key={event.id}><div className="event-date"><b>{new Date(event.starts_at).toLocaleDateString('en-IN',{day:'2-digit'})}</b><span>{new Date(event.starts_at).toLocaleDateString('en-IN',{month:'short'}).toUpperCase()}</span></div><div><b>{event.title}</b><span>{new Date(event.starts_at).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'})}{event.location?' · '+event.location:''}</span></div></div>):!loading&&<div className="empty-state"><CalendarDays size={22}/><span>No upcoming campus events.</span></div>}</section><section className="panel"><PanelHeader title="Campus notices" subtitle="Latest messages for your campus"/>{notices.length?notices.map(notice=><div className="notice-item" key={notice.id}><Tag tone={notice.audience_role==='student'?'blue':'violet'}>{notice.audience_role?notice.audience_role.toUpperCase():'CAMPUS UPDATE'}</Tag><h3>{notice.title}</h3><p>{notice.body}</p><span>{new Date(notice.published_at).toLocaleDateString('en-IN',{dateStyle:'medium'})}</span></div>):!loading&&<div className="empty-state"><Bell size={22}/><span>No campus notices yet.</span></div>}</section></div></>;
}

function StudentView({view,setView,setQuizOpen,notify,user,profile,setProfile}){
  if(view==='My classes')return <StudentClasses user={user} profile={profile} notify={notify}/>;
  if(view==='Help & support')return <SupportDesk user={user} role="student" notify={notify}/>;
  if(view==='Attendance')return <StudentAttendance user={user} notify={notify}/>;
  if(view==='Assignments')return <StudentAssignments user={user} notify={notify}/>;
  if(view==='Study library')return <StudentLibrary user={user} notify={notify}/>;
  if(view==='Teacher reviews')return <StudentReviews user={user} notify={notify}/>;
  if(view==='Calendar & notices')return <StudentCalendar user={user}/>;
  return <SettingsView notify={notify} user={user} profile={profile} role="student" setProfile={setProfile}/>;
}

function TeacherView({view,setView,notify,user,profile,setProfile}){
  if(view==='My classes')return <TeacherClasses user={user} notify={notify} setView={setView}/>;
  if(view==='Help & support')return <SupportDesk user={user} role="teacher" notify={notify}/>;
  if(view==='Attendance')return <TeacherAttendance user={user} notify={notify}/>;
  if(view==='Assignments')return <TeacherAssignments user={user} notify={notify}/>;
  if(view==='Syllabus & materials')return <TeacherContent user={user} notify={notify}/>;
  if(view==='Student reviews')return <TeacherReviews user={user} notify={notify}/>;
  if(view==='Notices')return <NoticesView role="teacher" user={user} notify={notify}/>;
  return <SettingsView notify={notify} user={user} profile={profile} role="teacher" setProfile={setProfile}/>;
}
function CampusIdentityCard({profile,setProfile,notify}){
  const [campus,setCampus]=useState(profile?.managedCampus||null),[editing,setEditing]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  useEffect(()=>{
    let active=true;
    getAdminCampus().then(record=>{if(active){setCampus(record);setProfile?.(current=>({...current,managedCampus:record}))}}).catch(err=>{if(active)setError(err.message)});
    return()=>{active=false};
  },[]);
  const save=async event=>{
    event.preventDefault();setBusy(true);setError('');
    const form=new FormData(event.currentTarget),name=String(form.get('name')||'').trim(),address=String(form.get('address')||'').trim();
    try{
      const {data,error}=await supabase.rpc('update_my_campus_identity',{p_name:name,p_address:address||null});
      if(error)throw error;
      const updated=Array.isArray(data)?data[0]:data;
      if(!updated?.id)throw new Error('Campus details were not returned. Refresh and try again.');
      setCampus(updated);setProfile?.(current=>({...current,managedCampus:updated}));setEditing(false);notify('Campus name and details saved.');
    }catch(err){setError(err.message)}finally{setBusy(false)}
  };
  return <section className="panel campus-identity-card">
    <div className="campus-identity-heading"><span className="settings-icon"><Building2 size={19}/></span><div><span className="eyebrow">CAMPUS IDENTITY · FIRST SETUP</span><h2>{campus?.name||'Name your campus'}</h2><p>{campus?`Campus ID: ${campus.campus_code}`:'Loading your campus details…'}</p></div>{campus&&<button className="btn btn-secondary" type="button" onClick={()=>{setError('');setEditing(value=>!value)}}>{editing?'Cancel':'Edit campus details'}</button>}</div>
    {campus?.address&&<p className="campus-identity-address">{campus.address}</p>}
    {editing&&<form className="campus-identity-form" onSubmit={save}><label>Campus name<input name="name" required maxLength={120} defaultValue={campus?.name||''} placeholder="e.g. North City College"/></label><label>Campus address<input name="address" maxLength={240} defaultValue={campus?.address||''} placeholder="City, state"/></label>{error&&<p className="form-error">{error}</p>}<button className="btn btn-primary" disabled={busy}>{busy?'Saving…':'Save campus identity'}</button></form>}
    {!editing&&error&&<p className="form-error">{error}</p>}
  </section>;
}

function AdminView({view,notify,user,profile,setProfile,setView}){
  if(view==='Settings')return <SettingsView notify={notify} user={user} profile={profile} role="admin" setProfile={setProfile}/>;
  if(view==='Campus calendar')return <CampusCalendar user={user} notify={notify}/>;
  if(view==='Routines')return <CampusRoutines/>;
  if(view==='Activity log')return <CampusActivityLog/>;
  if(view==='Support inbox')return <SupportDesk user={user} role="admin" notify={notify}/>;
  if(view==='Academics'||view==='Academic sessions'||view==='Branches')return <AdminSessions notify={notify} user={user}/>;
  if(view==='Students')return <CampusStudents notify={notify}/>;
  if(view==='Teaching assignments')return <AdminTeachingAssignments user={user} notify={notify} setView={setView}/>;
  if(view==='Teachers')return <AdminTeachers notify={notify}/>;
  if(view==='Classes')return <AdminClasses user={user} notify={notify} setView={setView}/>;
  if(view==='Campus notices')return <NoticesView role="admin" user={user} notify={notify}/>;
  if(view==='Attendance')return <AdminAttendance notify={notify}/>;
  return <><PageHeading eyebrow="CAMPUS ADMINISTRATION" title="Campus overview" subtitle="Manage campus identity, then connect sessions, branches, classes and people."/><CampusIdentityCard profile={profile} setProfile={setProfile} notify={notify}/><Dashboard role="admin" displayName={profile?.full_name||'Campus Admin'} profile={profile} user={user} setView={setView} notify={notify}/></>;
}
function AdminSessions({notify,user}){
  const [sessions,setSessions]=useState([]),[branches,setBranches]=useState([]),[links,setLinks]=useState([]),[selected,setSelected]=useState(''),[curriculumBranchId,setCurriculumBranchId]=useState(''),[curriculumSubjects,setCurriculumSubjects]=useState([]),[semesterDraft,setSemesterDraft]=useState({}),[editingSession,setEditingSession]=useState(null),[editingSubject,setEditingSubject]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const reload=async()=>{const [s,b,l]=await Promise.all([supabase.from('academic_sessions').select('id,name,starts_on,ends_on,is_active').order('starts_on',{ascending:false}),listBranches({includeInactive:true}),listSessionBranchLinks()]);if(s.error)throw s.error;const next=s.data||[];setSessions(next);setBranches(b);setLinks(l);setSelected(current=>next.some(x=>x.id===current)?current:next[0]?.id||'')};
  useEffect(()=>{reload().catch(e=>setError(e.message))},[]);
  const submitSession=async e=>{e.preventDefault();setBusy(true);setError('');const f=new FormData(e.currentTarget),fields={name:String(f.get('name')||'').trim(),starts_on:f.get('starts_on')||null,ends_on:f.get('ends_on')||null};try{if(editingSession){await updateAcademicSession(editingSession.id,fields);notify('Academic batch updated.');setEditingSession(null)}else{const row=await createAcademicSession(fields);setSelected(row.id);notify('Academic batch created. Existing active branches were linked automatically.')}await reload()}catch(e){setError(e.message)}finally{setBusy(false)}};
  const toggleSession=async row=>{setBusy(true);setError('');try{const {error}=await supabase.from('academic_sessions').update({is_active:!row.is_active}).eq('id',row.id);if(error)throw error;notify(row.is_active?'Batch paused.':'Batch activated.');await reload()}catch(e){setError(e.message)}finally{setBusy(false)}};
  const deleteSession=async row=>{if(!window.confirm('Delete batch “'+row.name+'”? This is allowed only when it has no classes or student enrollments.'))return;setBusy(true);setError('');try{const [c,e]=await Promise.all([supabase.from('classes').select('id',{count:'exact',head:true}).eq('academic_session_id',row.id),supabase.from('campus_enrollments').select('id',{count:'exact',head:true}).eq('session_id',row.id)]);if(c.error)throw c.error;if(e.error)throw e.error;if((c.count||0)+(e.count||0))throw new Error('This batch has classes or student enrollments. Pause it to preserve history.');const {data,error}=await supabase.from('academic_sessions').delete().eq('id',row.id).select('id').maybeSingle();if(error)throw error;if(!data)throw new Error('Batch was not deleted. Refresh and try again.');notify('Academic batch deleted.');await reload()}catch(e){setError(e.message)}finally{setBusy(false)}};
  const selectedBranches=links.filter(x=>x.session_id===selected),available=branches.filter(b=>b.is_active&&!selectedBranches.some(x=>x.branch_id===b.id));
  const linkBranch=async e=>{e.preventDefault();setBusy(true);setError('');const branchId=new FormData(e.currentTarget).get('branch_id');try{const authUser=(await supabase.auth.getUser()).data.user;await linkBranchToSession(authUser,selected,branchId);await reload();setCurriculumBranchId(branchId);notify('Branch added to this academic batch. Add its semester subjects below.')}catch(e){setError(e.message)}finally{setBusy(false)}};
  const removeBranchLink=async row=>{setBusy(true);setError('');try{const [c,e]=await Promise.all([supabase.from('classes').select('id',{count:'exact',head:true}).eq('academic_session_id',row.session_id).eq('branch_id',row.branch_id),supabase.from('campus_enrollments').select('id',{count:'exact',head:true}).eq('session_id',row.session_id).eq('branch_id',row.branch_id)]);if(c.error)throw c.error;if(e.error)throw e.error;if((c.count||0)+(e.count||0))throw new Error('This branch cohort has classes or student enrollments. Keep it linked to preserve records.');if(!window.confirm('Remove '+(row.branch?.code||'this branch')+' from '+(row.session?.name||'this batch')+'?'))return;const {data,error}=await supabase.from('session_branches').delete().eq('session_id',row.session_id).eq('branch_id',row.branch_id).select('branch_id').maybeSingle();if(error)throw error;if(!data)throw new Error('Branch cohort was not removed.');notify('Branch removed from this batch.');await reload()}catch(e){setError(e.message)}finally{setBusy(false)}};
  const saveSemester=async row=>{setBusy(true);setError('');try{await updateCohortSemester(row.session_id,row.branch_id,Number(semesterDraft[row.branch_id]??row.current_semester??1));notify('Current semester saved for '+row.session?.name+' · '+row.branch?.code+'.');await reload()}catch(e){setError(e.message)}finally{setBusy(false)}};
  const currentLink=selectedBranches.find(x=>x.branch_id===curriculumBranchId);
  useEffect(()=>{if(!selectedBranches.some(x=>x.branch_id===curriculumBranchId))setCurriculumBranchId(selectedBranches[0]?.branch_id||'')},[selected,links]);
  useEffect(()=>{let live=true;if(!selected||!curriculumBranchId){setCurriculumSubjects([]);return()=>{live=false}}listSessionBranchSubjects(selected,curriculumBranchId).then(rows=>{if(live)setCurriculumSubjects(rows)}).catch(e=>{if(live)setError(e.message)});return()=>{live=false}},[selected,curriculumBranchId,links]);
  const saveSubject=async e=>{e.preventDefault();setBusy(true);setError('');const f=new FormData(e.currentTarget);try{const authUser=(await supabase.auth.getUser()).data.user;if(editingSubject){await updateSessionBranchSubject({sessionId:selected,branchId:curriculumBranchId,subjectId:editingSubject.id,name:f.get('name'),code:f.get('code'),semester:f.get('semester')});notify('Subject and semester updated for this batch.')}else{await addSessionBranchSubject({sessionId:selected,branchId:curriculumBranchId,name:f.get('name'),code:f.get('code'),semester:f.get('semester'),userId:authUser.id});notify('Subject added to this batch curriculum.')}setEditingSubject(null);await reload()}catch(e){setError(e.message)}finally{setBusy(false)}};
  const removeSubject=async row=>{if(!window.confirm('Remove '+row.code+' from this batch curriculum? Existing class links are protected.'))return;setBusy(true);setError('');try{await removeSessionBranchSubject({sessionId:selected,branchId:curriculumBranchId,subjectId:row.id});setCurriculumSubjects(await listSessionBranchSubjects(selected,curriculumBranchId));notify('Subject removed from this batch curriculum.')}catch(e){setError(e.message.includes('foreign key')?'A class already uses this subject. Archive or update that class first.':e.message)}finally{setBusy(false)}};
  return <>
    <PageHeading eyebrow="ACADEMIC WORKSPACE" title="Academics" subtitle="Set up batches, branch cohorts, curriculum and semester progression in one connected workflow."/>
    <form key={editingSession?.id||'new-session'} className="panel notice-compose" onSubmit={submitSession}>
      <h3>{editingSession?'Edit academic batch':'Create academic batch'}</h3>
      <label>Batch name<input name="name" required defaultValue={editingSession?.name||''} placeholder="2024–28"/></label>
      <div className="form-row"><label>Starts<input name="starts_on" type="date" defaultValue={editingSession?.starts_on||''}/></label><label>Ends<input name="ends_on" type="date" defaultValue={editingSession?.ends_on||''}/></label></div>
      {error&&<p className="form-error">{error}</p>}
      <div className="class-actions"><button className="btn btn-primary" disabled={busy}>{busy?'Saving…':editingSession?'Save batch':'Create batch'}</button>{editingSession&&<button type="button" className="btn btn-secondary" onClick={()=>setEditingSession(null)}>Cancel edit</button>}</div>
    </form>
    <section className="panel table-panel">
      <PanelHeader title="1 · Academic batches" subtitle="Edit names and dates, pause a batch, or delete only when no student or class history depends on it."/>
      <DataTable headers={['BATCH','START','END','STATUS','ACTIONS']} rows={sessions.map(row=>[row.name,row.starts_on||'—',row.ends_on||'—',<Tag tone={row.is_active?'green':'gray'}>{row.is_active?'Active':'Paused'}</Tag>,<div className="class-actions"><button className="btn btn-secondary btn-small" disabled={busy} onClick={()=>setEditingSession(row)}>Edit</button><button className="small-outline" disabled={busy} onClick={()=>toggleSession(row)}>{row.is_active?'Pause':'Activate'}</button><button className="btn btn-danger btn-small" disabled={busy} onClick={()=>deleteSession(row)}>Delete</button></div>])}/>
    </section>
    {sessions.length>0&&<section className="panel table-panel">
      <PanelHeader title="2 · Branch cohorts and current semester" subtitle="Each batch can contain multiple branches; each branch advances independently."/>
      <label>Academic batch<select value={selected} onChange={e=>setSelected(e.target.value)}>{sessions.map(row=><option key={row.id} value={row.id}>{row.name}{row.is_active?'':' · paused'}</option>)}</select></label>
      <form className="form-row" onSubmit={linkBranch}><label>Add branch to this batch<select name="branch_id" required disabled={!available.length}><option value="">{available.length?'Choose an active branch':'No unlinked active branches'}</option>{available.map(row=><option key={row.id} value={row.id}>{row.code} · {row.name}</option>)}</select></label><button className="btn btn-primary" disabled={busy||!available.length}>Add branch</button></form>
      <DataTable headers={['BRANCH','CURRENT SEMESTER','ACTIONS']} rows={selectedBranches.map(row=>[row.branch?.code+' · '+row.branch?.name,<select value={semesterDraft[row.branch_id]??row.current_semester??1} onChange={e=>setSemesterDraft(d=>({...d,[row.branch_id]:e.target.value}))}>{Array.from({length:12},(_,i)=><option value={i+1} key={i+1}>Semester {i+1}</option>)}</select>,<div className="class-actions"><button className="btn btn-secondary btn-small" disabled={busy||Number(semesterDraft[row.branch_id]??row.current_semester??1)===(row.current_semester||1)} onClick={()=>saveSemester(row)}>Save semester</button><button className="btn btn-danger btn-small" disabled={busy} onClick={()=>removeBranchLink(row)}>Remove from batch</button></div>])}/>
      {!selectedBranches.length&&<p className="empty-note">No branches are linked to this batch. Choose an active campus branch above.</p>}
    </section>}
    {sessions.length>0&&<section className="panel table-panel">
      <PanelHeader title="3 · Semester curriculum" subtitle="Add or edit subject codes and semester placement for the selected batch and branch."/>
      <div className="form-row"><label>Batch<select value={selected} onChange={e=>setSelected(e.target.value)}>{sessions.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select></label><label>Branch<select value={curriculumBranchId} onChange={e=>setCurriculumBranchId(e.target.value)} disabled={!selectedBranches.length}><option value="">Choose a linked branch</option>{selectedBranches.map(row=><option key={row.branch_id} value={row.branch_id}>{row.branch?.code} · {row.branch?.name}</option>)}</select></label></div>
      {currentLink&&<p className="form-note">Current cohort semester: Semester {currentLink.current_semester||1}. Subject name and code are shared by that branch’s batches; semester placement is specific to this batch. A move is blocked if an existing class would become inconsistent.</p>}
      <form key={(editingSubject?.id||'new')+selected+curriculumBranchId} className="form-row" onSubmit={saveSubject}>
        <label>Subject name<input name="name" required defaultValue={editingSubject?.name||''} placeholder="Data Structures" disabled={!curriculumBranchId}/></label>
        <label>Subject code<input name="code" required defaultValue={editingSubject?.code||''} placeholder="CS201" disabled={!curriculumBranchId}/></label>
        <label>Semester<select name="semester" defaultValue={editingSubject?.semester||currentLink?.current_semester||1} disabled={!curriculumBranchId}>{Array.from({length:12},(_,i)=><option key={i+1} value={i+1}>Semester {i+1}</option>)}</select></label>
        <button className="btn btn-primary" disabled={busy||!curriculumBranchId}>{busy?'Saving…':editingSubject?'Save subject':'Add subject'}</button>
        {editingSubject&&<button type="button" className="btn btn-secondary" onClick={()=>setEditingSubject(null)}>Cancel edit</button>}
      </form>
      {error&&<p className="form-error">{error}</p>}
      <DataTable headers={['SUBJECT','CODE','SEMESTER','ACTIONS']} rows={curriculumSubjects.map(row=>[row.name,row.code,'Semester '+row.semester,<div className="class-actions"><button className="btn btn-secondary btn-small" disabled={busy} onClick={()=>setEditingSubject(row)}>Edit</button><button className="btn btn-danger btn-small" disabled={busy} onClick={()=>removeSubject(row)}>Delete</button></div>])}/>
      {!curriculumSubjects.length&&<p className="empty-note">No subjects in this cohort yet.</p>}
    </section>}
    <AdminBranches user={user} notify={notify} embedded/>
  </>;
}
function CampusStudents({notify}){
 const [rows,setRows]=useState([]),[error,setError]=useState(''),[busy,setBusy]=useState(''),[tab,setTab]=useState('applications'),[query,setQuery]=useState(''),[rolloverBusy,setRolloverBusy]=useState(false),[rolloverMessage,setRolloverMessage]=useState(''),[rollDraft,setRollDraft]=useState({}),[rollSaving,setRollSaving]=useState('');
 const reload=async()=>{const [enrollmentResult,profiles]=await Promise.all([supabase.from('campus_enrollments').select('id,user_id,student_code,college_registration_number,college_roll_number,status,requested_at,branch:branches(name,code),session:academic_sessions(name)').order('requested_at',{ascending:false}),listProfiles('student')]);if(enrollmentResult.error)throw enrollmentResult.error;const enrollmentByUser=new Map((enrollmentResult.data||[]).map(x=>[x.user_id,x]));setRows(profiles.map(student=>({...student,enrollment:enrollmentByUser.get(student.id)})))};
 useEffect(()=>{reload().catch(e=>setError(e.message))},[]);
 const decide=async(id,approve)=>{setBusy(id);setError('');try{const {error}=await supabase.rpc('review_campus_enrollment',{target_enrollment:id,approve});if(error)throw error;notify(approve?'Student approved for this campus.':'Campus registration declined.');await reload()}catch(e){setError(e.message)}finally{setBusy('')}};
 const setStatus=async(row,next)=>{setBusy(row.id);setError('');try{const {error}=await supabase.from('profiles').update({account_status:next}).eq('id',row.id);if(error)throw error;notify(next==='active'?'Student access restored.':'Student account suspended.');await reload()}catch(e){setError(e.message)}finally{setBusy('')}};
 const saveCollegeRoll=async row=>{
  const enrollment=row.enrollment;if(!enrollment?.id)return;
  const roll=String(rollDraft[enrollment.id]??enrollment.college_roll_number??'').trim().toUpperCase();
  if(!roll){setError('Enter the college-issued roll number before saving.');return}
  setRollSaving(enrollment.id);setError('');
  try{
   const {error}=await supabase.from('campus_enrollments').update({college_roll_number:roll}).eq('id',enrollment.id);
   if(error)throw error;
   setRollDraft(old=>({...old,[enrollment.id]:roll}));notify('College roll number saved.');await reload();
  }catch(err){setError(err.code==='23505'?'That roll number is already in use for this branch and session.':err.message)}
  finally{setRollSaving('')}
 };
 const importRollover=async e=>{e.preventDefault();setRolloverBusy(true);setRolloverMessage('');setError('');let moved=0;try{const form=e.currentTarget,file=form.querySelector('input[type=file]')?.files?.[0];if(!file)throw new Error('Choose the student rollover CSV first.');const lines=(await file.text()).replace(/^\uFEFF/,'').split(/\r?\n/).filter(x=>x.trim());if(lines.length<2)throw new Error('The CSV has no student rows.');const headers=parseCsvLine(lines[0]).map(x=>x.toLowerCase());const emailAt=headers.indexOf('email'),branchAt=headers.indexOf('branch_code'),sessionAt=headers.indexOf('session_name');if([emailAt,branchAt,sessionAt].some(x=>x<0))throw new Error('CSV columns must be email, branch_code, session_name.');const branchesResult=await supabase.from('branches').select('id,code').eq('is_active',true);if(branchesResult.error)throw branchesResult.error;const sessionsResult=await supabase.from('academic_sessions').select('id,name').eq('is_active',true);if(sessionsResult.error)throw sessionsResult.error;const byEmail=new Map(rows.filter(x=>x.account_status==='active'&&x.enrollment?.status==='active').map(x=>[x.email.toLowerCase(),x]));const byBranch=new Map((branchesResult.data||[]).map(x=>[x.code.toUpperCase(),x]));const bySession=new Map((sessionsResult.data||[]).map(x=>[x.name.trim().toLowerCase(),x]));const groups=new Map(),invalid=[];for(const line of lines.slice(1)){const cols=parseCsvLine(line);if(!cols.some(Boolean))continue;const student=byEmail.get((cols[emailAt]||'').toLowerCase()),branch=byBranch.get((cols[branchAt]||'').toUpperCase()),session=bySession.get((cols[sessionAt]||'').toLowerCase());if(!student||!branch||!session){invalid.push(cols[emailAt]||'Unknown email');continue}const key=branch.id+'|'+session.id;const group=groups.get(key)||{branch,session,users:[]};if(!group.users.includes(student.id))group.users.push(student.id);groups.set(key,group)}if(!groups.size)throw new Error('No valid active student rows were found. Check email, branch code and session name.');const failures=[];for(const group of groups.values()){const {data,error}=await supabase.rpc('rollover_campus_students',{target_user_ids:group.users,target_branch:group.branch.id,target_session:group.session.id});if(error)failures.push(error.message);else moved+=Number(data)||0}await reload();form.reset();if(failures.length)setRolloverMessage(`${moved} students moved. Some groups failed: ${failures.join('; ')}`);else setRolloverMessage(`${moved} students moved to their new branch and session.${invalid.length?' '+invalid.length+' CSV rows were skipped because the email or code was not found.':''}`)}catch(err){setError(err.message)}finally{setRolloverBusy(false)}};
 const visible=rows.filter(r=>{const e=r.enrollment;const isPending=r.account_status==='pending'||e?.status==='pending';return(tab==='applications'?isPending:true)&&[r.full_name,r.email,r.mobile,r.campus_id,e?.college_registration_number,e?.college_roll_number,e?.student_code,e?.branch?.name].some(x=>(x||'').toLowerCase().includes(query.toLowerCase()))});
 const exportRows=()=>downloadCsv('campus-students.csv',['Name','College registration no.','College roll no.','App student code','Email','Mobile','Parent or guardian','Guardian mobile','Emergency contact','Emergency phone','Branch','Session','Status','Registered'],visible.map(r=>[r.full_name,r.enrollment?.college_registration_number||'',r.enrollment?.college_roll_number||'',r.enrollment?.student_code||r.campus_id,r.email,r.mobile,r.guardian_name,r.guardian_mobile,r.emergency_contact_name,r.emergency_contact_mobile,r.enrollment?.branch?.name,r.enrollment?.session?.name,r.account_status,r.created_at]));
 return <><PageHeading eyebrow="CAMPUS REGISTRATION" title="Students" subtitle="Review enrollment requests, search the directory and manage campus access." action={<button className="btn btn-secondary" onClick={exportRows}><ArrowDownToLine size={15}/> Export CSV</button>}/>{error&&<p className="form-error">{error}</p>}
 <section className="panel table-panel"><div className="directory-tools"><div className="auth-tabs"><button className={tab==='applications'?'active':''} onClick={()=>setTab('applications')}>Applications ({rows.filter(r=>r.account_status==='pending'||r.enrollment?.status==='pending').length})</button><button className={tab==='directory'?'active':''} onClick={()=>setTab('directory')}>Student directory ({rows.length})</button></div><label className="search-field"><Search size={16}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search name, email or branch"/></label></div>
 <DataTable headers={tab==='applications'?['STUDENT','COLLEGE REG NO.','ROLL NO.','APP CODE','BRANCH · SESSION','STATUS','REVIEW']:['STUDENT','COLLEGE REG NO.','ROLL NO.','BRANCH · SESSION','EMAIL','GUARDIAN · PHONE','EMERGENCY · PHONE','STATUS','ACCESS']} rows={visible.map(r=>{const e=r.enrollment;const status=r.account_status==='pending'?(e?.status||'pending'):r.account_status;const branchSession=(e?.branch?.code||e?.branch?.name||'—')+' · '+(e?.session?.name||'—');return tab==='applications'?[<div><b>{r.full_name||'—'}</b><br/><small>{r.email}</small></div>,e?.college_registration_number||'—',e?.college_roll_number||'—',e?.student_code||r.campus_id||'—',branchSession,<Tag tone={status==='active'?'green':status==='pending'?'amber':'gray'}>{status}</Tag>,e?.status==='pending'?<div className="class-actions"><button className="small-outline" disabled={busy===r.id} onClick={()=>decide(e.id,true)}>Approve</button><button className="text-action" disabled={busy===r.id} onClick={()=>decide(e.id,false)}>Decline</button></div>:'—']:[<div><b>{r.full_name}</b><br/><small>{r.mobile||'No phone on file'}</small></div>,e?.college_registration_number||'—',<div className="roll-number-editor"><b>{e?.college_roll_number||'Not set'}</b>{e?.id&&<div><input aria-label={'College roll number for '+r.full_name} value={rollDraft[e.id]??e?.college_roll_number??''} onChange={event=>setRollDraft(old=>({...old,[e.id]:event.target.value}))} maxLength={80} placeholder="Enter college roll number"/><button className="small-outline" disabled={rollSaving===e.id||!String(rollDraft[e.id]??e?.college_roll_number??'').trim()} onClick={()=>saveCollegeRoll(r)}>{rollSaving===e.id?'Saving…':'Save'}</button></div>}</div>,branchSession,r.email,(r.guardian_name||'—')+' · '+(r.guardian_mobile||'—'),(r.emergency_contact_name||'—')+' · '+(r.emergency_contact_mobile||'—'),<Tag tone={r.account_status==='active'?'green':r.account_status==='pending'?'amber':'gray'}>{r.account_status}</Tag>,r.account_status==='active'?<button className="btn btn-secondary btn-small" disabled={busy===r.id} onClick={()=>setStatus(r,'suspended')}>Suspend</button>:r.account_status==='suspended'?<button className="small-outline" disabled={busy===r.id} onClick={()=>setStatus(r,'active')}>Restore</button>:'Waiting']})}/></section>{tab==='directory'&&<section className="panel notice-compose"><span className="eyebrow">ACADEMIC ROLLOVER</span><h3>Move students to a new branch and session</h3><p>Upload a CSV with <b>email, branch_code, session_name</b>. Only active, approved students are moved. Their old class memberships are closed so they can request classes for the new session.</p><button type="button" className="text-action" onClick={()=>downloadCsv('student-session-rollover-template.csv',['email','branch_code','session_name'],[['student@example.com','CSE','2026–27']])}>Download CSV template <ArrowDownToLine size={14}/></button><form className="form-row" onSubmit={importRollover}><label>Roster CSV<input type="file" accept=".csv,text/csv" required/></label><button className="btn btn-primary" disabled={rolloverBusy}>{rolloverBusy?'Moving students…':'Import session rollover'}</button></form>{rolloverMessage&&<p className="form-note">{rolloverMessage}</p>}</section>}</>;
}

function PlatformAdminView({view,notify,user,profile,setProfile}){
  if(view==='Settings')return <SettingsView notify={notify} user={user} profile={profile} role="platform_admin" setProfile={setProfile}/>;
  const [campuses,setCampuses]=useState([]),[error,setError]=useState(''),[busy,setBusy]=useState(false),[selectedCampus,setSelectedCampus]=useState('');
  const reload=async()=>{const {data,error}=await supabase.from('campuses').select('id,campus_code,name,address,is_active,created_at').order('created_at',{ascending:false});if(error)throw error;setCampuses(data||[])};
  useEffect(()=>{reload().catch(e=>setError(e.message))},[]);
  const assignAdmin=async e=>{e.preventDefault();setBusy(true);setError('');const form=e.currentTarget,f=new FormData(form);try{const {error}=await supabase.rpc('assign_campus_admin',{target_campus:f.get('campus_id'),admin_email:f.get('email')});if(error)throw error;notify('Campus admin access assigned. They can now sign in as Campus admin.');form.reset()}catch(e){setError(e.message)}finally{setBusy(false)}};
  const createSession=async e=>{e.preventDefault();setBusy(true);setError('');const form=e.currentTarget,f=new FormData(form);try{const {error}=await supabase.from('academic_sessions').insert({campus_id:f.get('campus_id'),name:f.get('name'),starts_on:f.get('starts_on')||null,ends_on:f.get('ends_on')||null});if(error)throw error;notify('Academic session added to the campus.');form.reset()}catch(e){setError(e.message)}finally{setBusy(false)}};
  if(view==='Overview')return <><PageHeading eyebrow="PLATFORM ADMINISTRATION" title="Campus network" subtitle="Create and manage campuses. Each campus has its own ID and administration." action={<button className="btn btn-primary" onClick={()=>document.getElementById('campus-create')?.scrollIntoView({behavior:'smooth'})}><Plus size={16}/> Create campus</button>}/><div className="metrics-grid"><Metric icon={Building2} label="CAMPUSES" value={String(campuses.length).padStart(2,'0')} detail="Across the platform"/><Metric icon={ShieldCheck} label="ACCESS MODEL" value="Scoped" detail="Campus-level admins" tone="violet"/><Metric icon={Users} label="CAMPUS ADMINS" value="Assigned" detail="Manage access per campus" tone="mint"/></div><section className="panel table-panel"><PanelHeader title="Registered campuses" subtitle="Campus IDs are used during student and teacher registration"/><DataTable headers={['CAMPUS','CAMPUS ID','ADDRESS','STATUS']} rows={campuses.map(c=>[c.name,c.campus_code,c.address||'—',<Tag tone={c.is_active?'green':'gray'}>{c.is_active?'Active':'Paused'}</Tag>])}/></section><form id="campus-create" className="panel notice-compose" onSubmit={create}><h3>Create a campus</h3><p>Campus ID will be generated automatically after saving.</p><label>Campus name<input name="name" required placeholder="North City College"/></label><label>Address<input name="address" placeholder="City, state"/></label>{error&&<p className="form-error">{error}</p>}<button className="btn btn-primary" disabled={busy}>{busy?'Creating…':'Create campus'} <ArrowRight size={15}/></button></form><form className="panel notice-compose" onSubmit={assignAdmin}><h3>Assign a campus admin</h3><p>The person must already have an account in Master Campus. This grants admin access to the selected campus.</p><label>Campus<select name="campus_id" required value={selectedCampus} onChange={e=>setSelectedCampus(e.target.value)}><option value="">Select campus</option>{campuses.map(c=><option key={c.id} value={c.id}>{c.name} · {c.campus_code}</option>)}</select></label><label>Account email<input name="email" type="email" required placeholder="admin@campus.edu"/></label>{error&&<p className="form-error">{error}</p>}<button className="btn btn-secondary" disabled={busy||!campuses.length}>{busy?'Assigning…':'Assign campus admin'}</button></form><form className="panel notice-compose" onSubmit={createSession}><h3>Add an academic session</h3><p>Set the active term students can choose during registration.</p><label>Campus<select name="campus_id" required defaultValue=""><option value="">Select campus</option>{campuses.map(c=><option key={c.id} value={c.id}>{c.name} · {c.campus_code}</option>)}</select></label><label>Session name<input name="name" required placeholder="2026–27 · Fall"/></label><div className="form-row"><label>Starts<input name="starts_on" type="date"/></label><label>Ends<input name="ends_on" type="date"/></label></div>{error&&<p className="form-error">{error}</p>}<button className="btn btn-secondary" disabled={busy||!campuses.length}>{busy?'Saving…':'Add academic session'}</button></form></>;
  return <><PageHeading eyebrow="PLATFORM DIRECTORY" title="Campuses" subtitle="Campus ID, name, and registration status."/><section className="panel table-panel"><DataTable headers={['CAMPUS','CAMPUS ID','ADDRESS','STATUS']} rows={campuses.map(c=>[c.name,c.campus_code,c.address||'—',c.is_active?'Active':'Paused'])}/></section></>;
}

function NoticesView({role,user,notify}){const[classes,setClasses]=useState([]),[busy,setBusy]=useState(false),[error,setError]=useState('');useEffect(()=>{if(role==='teacher'&&user)loadMyClasses(user,'teacher').then(setClasses).catch(e=>setError(e.message))},[user?.id]);const submit=async e=>{e.preventDefault();setBusy(true);setError('');const form=e.currentTarget,f=new FormData(form);try{await publishNotice(user,{title:f.get('title'),body:f.get('body'),audience:role==='admin'?f.get('audience'):'class',class_id:role==='teacher'?f.get('class_id'):null});notify('Notice published.');form.reset()}catch(e){setError(e.message)}finally{setBusy(false)}};return <><PageHeading eyebrow="CAMPUS COMMUNICATION" title={role==='admin'?'Campus notices':'Class notices'} subtitle="Share a clear update with the people who need it."/><form className="panel notice-compose" onSubmit={submit}><div className="form-row"><label>Audience{role==='admin'?<select name="audience"><option value="campus">Whole campus</option><option value="teachers">Teachers</option><option value="students">Students</option></select>:<select name="class_id" required>{classes.map(c=><option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}</select>}</label></div><label>Title<input name="title" required maxLength="160" placeholder="A clear, friendly headline"/></label><label>Message<textarea name="body" rows="4" required placeholder="What should everyone know?"/></label>{error&&<p className="form-error">{error}</p>}<button className="btn btn-primary" disabled={busy}>{busy?'Publishing…':'Publish notice'} <ArrowRight size={15}/></button></form></>}

function CampusActivityLog(){
 const[rows,setRows]=useState([]),[error,setError]=useState(''),[query,setQuery]=useState('');
 useEffect(()=>{supabase.from('campus_activity_log').select('id,action,entity_type,entity_id,summary,created_at,actor:profiles!campus_activity_log_actor_id_fkey(full_name,email)').order('created_at',{ascending:false}).limit(500).then(({data,error})=>{if(error)setError(error.message);else setRows(data||[])})},[]);
 const visible=rows.filter(x=>[x.summary,x.entity_type,x.actor?.full_name,x.actor?.email].some(v=>(v||'').toLowerCase().includes(query.toLowerCase())));
 const exportRows=()=>downloadCsv('campus-activity-log.csv',['When','Action','Record type','Record ID','Actor','Summary'],visible.map(x=>[x.created_at,x.action,x.entity_type,x.entity_id,x.actor?.full_name||x.actor?.email,x.summary]));
 return <><PageHeading eyebrow="ACCOUNTABILITY" title="Campus activity" subtitle="Recent recorded changes to approvals, campus structure, attendance and announcements." action={<button className="btn btn-secondary" onClick={exportRows}><ArrowDownToLine size={15}/> Export CSV</button>}/>{error&&<p className="form-error">{error}</p>}<section className="panel table-panel"><div className="directory-tools"><label className="search-field"><Search size={16}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search action, record or staff member"/></label><span>{visible.length} records</span></div><DataTable headers={['WHEN','ACTION','RECORD','BY','SUMMARY']} rows={visible.map(x=>[new Date(x.created_at).toLocaleString(),x.action,`${x.entity_type} · ${x.entity_id||'—'}`,x.actor?.full_name||x.actor?.email||'System',x.summary])}/></section></>;
}

function SupportDesk({user,role,notify}){
 const[rows,setRows]=useState([]),[campusId,setCampusId]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[status,setStatus]=useState('open');
 const reload=async()=>{if(role==='admin'){const campus=await getAdminCampus();setCampusId(campus.id);const {data,error}=await supabase.from('campus_support_requests').select('id,category,title,description,status,resolution_note,created_at,updated_at,requester:profiles!campus_support_requests_created_by_fkey(full_name,email,role)').eq('campus_id',campus.id).order('created_at',{ascending:false});if(error)throw error;setRows(data||[])}else{const {data:enrollment,error:enrollmentError}=await supabase.from('campus_enrollments').select('campus_id').eq('user_id',user.id).eq('status','active').maybeSingle();if(enrollmentError)throw enrollmentError;if(!enrollment)throw new Error('Your campus enrollment is not active yet. Contact campus administration.');setCampusId(enrollment.campus_id);const {data,error}=await supabase.from('campus_support_requests').select('id,category,title,description,status,resolution_note,created_at,updated_at').eq('created_by',user.id).order('created_at',{ascending:false});if(error)throw error;setRows(data||[])}};
 useEffect(()=>{reload().catch(e=>setError(e.message))},[user?.id,role]);
 const submit=async e=>{e.preventDefault();setBusy(true);setError('');const form=new FormData(e.currentTarget);try{const {error}=await supabase.from('campus_support_requests').insert({campus_id:campusId,created_by:user.id,category:form.get('category'),title:form.get('title'),description:form.get('description')});if(error)throw error;notify('Support request sent to your campus admin.');form.reset();await reload()}catch(e){setError(e.message)}finally{setBusy(false)}};
 const updateStatus=async(row,next)=>{setBusy(true);setError('');try{const {error}=await supabase.from('campus_support_requests').update({status:next,resolution_note:next==='resolved'?(row.resolution_note||'Resolved by campus admin.'):row.resolution_note,updated_at:new Date().toISOString()}).eq('id',row.id);if(error)throw error;notify('Support request updated.');await reload()}catch(e){setError(e.message)}finally{setBusy(false)}};
 const filtered=rows.filter(x=>status==='all'||x.status===status);
 const exportRows=()=>downloadCsv('campus-support-requests.csv',['Created','Category','Title','Description','Requester','Role','Status','Resolution'],filtered.map(x=>[x.created_at,x.category,x.title,x.description,x.requester?.full_name||x.requester?.email,x.requester?.role,x.status,x.resolution_note]));
 return <><PageHeading eyebrow={role==='admin'?'CAMPUS OPERATIONS':'CAMPUS HELP DESK'} title={role==='admin'?'Support inbox':'Help & support'} subtitle={role==='admin'?'Track student and teacher requests through resolution.':'Send a private request to your campus administrator.'} action={role==='admin'?<button className="btn btn-secondary" onClick={exportRows}><ArrowDownToLine size={15}/> Export CSV</button>:null}/>{error&&<p className="form-error">{error}</p>}
 {role!=='admin'&&<form className="panel notice-compose" onSubmit={submit}><h3>Open a support request</h3><div className="form-row"><label>Category<select name="category"><option>General</option><option>Account access</option><option>Attendance</option><option>Enrollment</option><option>Class or subject</option><option>Safety / urgent</option></select></label><label>Subject<input name="title" maxLength="160" required placeholder="Briefly describe the issue"/></label></div><label>Details<textarea name="description" rows="4" maxLength="4000" required placeholder="Include the information your campus admin needs to help."/></label><button className="btn btn-primary" disabled={busy||!campusId}>{busy?'Sending…':'Send support request'}</button></form>}
 <section className="panel table-panel"><div className="directory-tools"><PanelHeader title={role==='admin'?'Campus requests':'My requests'} subtitle={`${rows.length} request${rows.length===1?'':'s'}`}/>{role==='admin'&&<label>Status<select value={status} onChange={e=>setStatus(e.target.value)}><option value="open">Open</option><option value="in_progress">In progress</option><option value="resolved">Resolved</option><option value="closed">Closed</option><option value="all">All statuses</option></select></label>}</div>{role==='admin'?<DataTable headers={['RECEIVED','REQUESTER','CATEGORY','REQUEST','STATUS','UPDATE']} rows={filtered.map(x=>[new Date(x.created_at).toLocaleString(),<div><b>{x.requester?.full_name||'—'}</b><br/><small>{x.requester?.email} · {x.requester?.role}</small></div>,x.category,<div><b>{x.title}</b><br/><small>{x.description}</small></div>,<Tag tone={x.status==='resolved'||x.status==='closed'?'green':x.status==='in_progress'?'blue':'amber'}>{x.status.replace('_',' ')}</Tag>,<select value={x.status} disabled={busy} onChange={e=>updateStatus(x,e.target.value)}><option value="open">Open</option><option value="in_progress">In progress</option><option value="resolved">Resolved</option><option value="closed">Closed</option></select>])}/>:<DataTable headers={['CREATED','CATEGORY','REQUEST','STATUS','ADMIN NOTE']} rows={rows.map(x=>[new Date(x.created_at).toLocaleString(),x.category,<div><b>{x.title}</b><br/><small>{x.description}</small></div>,<Tag tone={x.status==='resolved'||x.status==='closed'?'green':x.status==='in_progress'?'blue':'amber'}>{x.status.replace('_',' ')}</Tag>,x.resolution_note||'—'])}/>}</section></>;
}

function CampusCalendar({user,notify}){
  const [events,setEvents]=useState([]),[error,setError]=useState(''),[busy,setBusy]=useState(false),[campusId,setCampusId]=useState('');
  const reload=async()=>{const campus=await getAdminCampus();setCampusId(campus.id);const {data,error}=await supabase.from('events').select('id,title,description,starts_at,ends_at,location').eq('campus_id',campus.id).order('starts_at',{ascending:true});if(error)throw error;setEvents(data||[])};
  useEffect(()=>{reload().catch(e=>setError(e.message))},[user?.id]);
  const submit=async e=>{e.preventDefault();setBusy(true);setError('');const form=e.currentTarget,f=new FormData(form);try{const campus=await getAdminCampus();const {error}=await supabase.from('events').insert({campus_id:campus.id,created_by:user.id,title:f.get('title'),description:f.get('description')||null,starts_at:new Date(f.get('starts_at')).toISOString(),ends_at:f.get('ends_at')?new Date(f.get('ends_at')).toISOString():null,location:f.get('location')||null});if(error)throw error;notify('Campus event added.');form.reset();await reload()}catch(err){setError(err.message)}finally{setBusy(false)}};
  const remove=async id=>{try{const {error}=await supabase.from('events').delete().eq('id',id).eq('campus_id',campusId);if(error)throw error;setEvents(x=>x.filter(event=>event.id!==id));notify('Event removed from the campus calendar.')}catch(e){setError(e.message)}};
  const upcoming=events.filter(x=>new Date(x.starts_at)>=new Date());
  return <><PageHeading eyebrow="CAMPUS OPERATIONS" title="Campus calendar" subtitle="Plan events, academic dates and campus-wide activities." action={<button className="btn btn-secondary" onClick={()=>downloadCsv('campus-events.csv',['Title','Starts at','Ends at','Location','Description'],events.map(x=>[x.title,x.starts_at,x.ends_at,x.location,x.description]))}><ArrowDownToLine size={16}/> Export CSV</button>}/><div className="metrics-grid"><Metric icon={CalendarDays} label="UPCOMING EVENTS" value={String(upcoming.length)} detail="Across this campus"/><Metric icon={Building2} label="CAMPUS" value={campusId||'…'} detail="Events visible to campus members" tone="violet"/></div><form className="panel notice-compose" onSubmit={submit}><h3>Add campus event</h3><div className="form-row"><label>Event title<input name="title" maxLength="160" required placeholder="Orientation day"/></label><label>Location<input name="location" placeholder="Main auditorium"/></label></div><div className="form-row"><label>Starts<input type="datetime-local" name="starts_at" required/></label><label>Ends<input type="datetime-local" name="ends_at"/></label></div><label>Details<textarea name="description" rows="3" placeholder="Share timing, audience or preparation details"/></label>{error&&<p className="form-error">{error}</p>}<button className="btn btn-primary" disabled={busy||!campusId}>{busy?'Saving…':'Add event'}</button></form><section className="panel table-panel"><PanelHeader title="All campus events" subtitle={`${events.length} scheduled event${events.length===1?'':'s'}`}/><DataTable headers={['EVENT','STARTS','ENDS','LOCATION','ACTION']} rows={events.map(x=>[<div><b>{x.title}</b><br/><small>{x.description||''}</small></div>,new Date(x.starts_at).toLocaleString(),x.ends_at?new Date(x.ends_at).toLocaleString():'—',x.location||'—',<button className="btn btn-secondary btn-small" onClick={()=>remove(x.id)}>Remove</button>])}/></section></>;
}

function TeacherAssignments({user,notify}){
 const[classes,setClasses]=useState([]),[classId,setClassId]=useState(''),[subjects,setSubjects]=useState([]),[subjectId,setSubjectId]=useState(''),[rows,setRows]=useState([]),[error,setError]=useState(''),[open,setOpen]=useState(false),[busy,setBusy]=useState(false),[grades,setGrades]=useState({});
 const reload=async()=>{try{const c=await loadMyClasses(user,'teacher');setClasses(c);const nextId=classId||c[0]?.id;if(nextId&&!classId)setClassId(nextId);if(c.length){const {data,error}=await supabase.from('assignments').select('id,title,description,due_at,max_score,attachment_path,resource_url,mime_type,file_size,class_id,class:classes!assignments_class_id_fkey(name,code,term,branch:branches!classes_branch_id_fkey(name,code),session:academic_sessions!classes_academic_session_id_fkey(name)),class_subject:class_subjects!assignments_class_subject_fk(semester,subject:subjects!class_subjects_branch_id_subject_id_fkey(name,code)),submissions(id,student_id,storage_path,submitted_at,score,teacher_feedback,student:profiles(full_name,email))').in('class_id',c.map(x=>x.id)).order('due_at');if(error)throw error;setRows(data||[])}else setRows([])}catch(e){setError(e.message)}};
 useEffect(()=>{reload()},[user?.id]);useEffect(()=>{if(!classId){setSubjects([]);setSubjectId('');return}const allowed=new Set((classes.find(c=>c.id===classId)?.teachingSubjects||[]).map(x=>x.id));loadClassSubjects(classId).then(items=>{const assigned=items.filter(item=>allowed.has(item.id));setSubjects(assigned);setSubjectId(current=>assigned.some(item=>item.id===current)?current:assigned[0]?.id||'')}).catch(e=>setError(e.message))},[classId,classes]);
 const save=async e=>{e.preventDefault();setBusy(true);setError('');const form=e.currentTarget,f=new FormData(form);try{await createAssignment(user,{class_id:f.get('class_id'),class_subject_id:f.get('class_subject_id'),title:f.get('title'),description:f.get('description'),due_at:f.get('due_at')?new Date(f.get('due_at')).toISOString():null,max_score:Number(f.get('max_score'))||100,file:f.get('file')?.size?f.get('file'):null,resource_url:f.get('resource_url')});notify('Assignment published to the selected class.');setOpen(false);await reload()}catch(e){setError(e.message)}finally{setBusy(false)}};
 const grade=async submission=>{const value=grades[submission.id]||{score:submission.score??'',feedback:submission.teacher_feedback||''};if(value.score===''||Number(value.score)<0)throw new Error('Enter a score of zero or more.');const {error}=await supabase.from('submissions').update({score:Number(value.score),teacher_feedback:value.feedback||null}).eq('id',submission.id);if(error)throw error;notify('Score and feedback saved.');await reload()};
 const openSubmission=async submission=>{try{if(!submission.storage_path)throw new Error('No submission file was attached.');const {data,error}=await supabase.storage.from('assignment-submissions').createSignedUrl(submission.storage_path,90);if(error)throw error;window.open(data.signedUrl,'_blank','noopener,noreferrer')}catch(e){setError(e.message)}};
 const exportSubmissions=()=>downloadCsv('class-assignment-submissions.csv',['Assignment','Class','Student','Email','Submitted at','Score','Maximum score','Feedback'],rows.flatMap(a=>(a.submissions||[]).map(s=>[a.title,a.class?.code+' · '+a.class?.name,s.student?.full_name,s.student?.email,s.submitted_at,s.score,a.max_score,s.teacher_feedback])));
 return <><PageHeading eyebrow="GUIDE THE NEXT STEP" title="Assignments" subtitle="Publish work only for your assigned class subjects, review submissions and return scores." action={<div className="heading-actions"><button className="btn btn-secondary" onClick={exportSubmissions}><ArrowDownToLine size={15}/> Export submissions CSV</button><button className="btn btn-primary" disabled={!subjects.length} onClick={()=>setOpen(!open)}><Plus size={16}/> Create assignment</button></div>}/>{open&&<form className="panel notice-compose" onSubmit={save}><div className="form-row"><label>Class<select name="class_id" value={classId} onChange={e=>setClassId(e.target.value)} required>{classes.map(c=><option key={c.id} value={c.id}>{c.session?.name} · {c.branch?.code} · {c.code} · {c.name}</option>)}</select></label><label>Assigned subject<select name="class_subject_id" required value={subjectId} onChange={e=>setSubjectId(e.target.value)}>{subjects.map(s=><option key={s.id} value={s.id}>{s.subject?.code} · {s.subject?.name} · Semester {s.semester||'—'}</option>)}</select></label></div><label>Due date<input type="datetime-local" name="due_at"/></label><label>Assignment title<input name="title" required/></label><label>Instructions<textarea name="description" rows="4" required/></label><div className="form-row"><label>Attach PDF or CSV<input name="file" type="file" accept=".pdf,.csv,application/pdf,text/csv,application/vnd.ms-excel"/></label><label>Or share a link<input name="resource_url" type="url" placeholder="https://…"/></label></div><small>One attachment or link is optional. Upload limit: 10 MB.</small><label>Maximum score<input type="number" name="max_score" min="1" defaultValue="100"/></label>{error&&<p className="form-error">{error}</p>}<button className="btn btn-primary" disabled={busy||!classes.length||!subjectId}>{busy?'Publishing…':'Publish assignment'}</button></form>}{error&&!open&&<p className="form-error">{error}</p>}<div className="assignment-review-list">{rows.map(a=><details className="panel assignment-review" key={a.id}><summary><span><b>{a.title}</b><small>{a.class?.session?.name} · {a.class?.code} · {a.class?.name} · {a.class_subject?.subject?.name||'Class'} · {a.class_subject?.semester?`Semester ${a.class_subject.semester} · `:''}{a.due_at?new Date(a.due_at).toLocaleDateString():'No due date'}</small></span><Tag tone={a.submissions?.length?'blue':'gray'}>{a.submissions?.length||0} submitted</Tag></summary>{(a.attachment_path||a.resource_url)&&<button className="text-action" onClick={async()=>{try{window.open(a.resource_url||await downloadMaterial(a.attachment_path),'_blank','noopener,noreferrer')}catch(e){setError(e.message)}}}><ArrowDownToLine size={14}/> Open assignment resource</button>}<div className="submission-list">{!a.submissions?.length?<p className="empty-copy">Student submissions will appear here.</p>:a.submissions.map(s=>{const value=grades[s.id]||{score:s.score??'',feedback:s.teacher_feedback||''};return <div className="submission-review-row" key={s.id}><div><b>{s.student?.full_name||s.student?.email||'Student'}</b><small>{s.submitted_at?`Submitted ${new Date(s.submitted_at).toLocaleString()}`:'Submission pending'}</small><button type="button" className="text-action" onClick={()=>openSubmission(s)}><ArrowDownToLine size={14}/> Open submitted file</button></div><label>Score<input type="number" min="0" max={a.max_score||undefined} value={value.score} onChange={e=>setGrades(x=>({...x,[s.id]:{...value,score:e.target.value}}))}/></label><label>Feedback<textarea rows="2" value={value.feedback} onChange={e=>setGrades(x=>({...x,[s.id]:{...value,feedback:e.target.value}}))}/></label><button type="button" className="btn btn-primary btn-small" disabled={busy} onClick={()=>grade(s).catch(e=>setError(e.message))}>Return grade</button></div>})}</div></details>)}</div></>}

function TeacherContent({user,notify}){
 const[classes,setClasses]=useState([]),[selected,setSelected]=useState(''),[subjects,setSubjects]=useState([]),[selectedSubject,setSelectedSubject]=useState(''),[units,setUnits]=useState([]),[materials,setMaterials]=useState([]),[routines,setRoutines]=useState([]),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const reload=async id=>{if(!id)return;try{const [u,m,classRows,r]=await Promise.all([supabase.from('syllabus_units').select('id,class_id,class_subject_id,title,description,sort_order,attachment_path,resource_url').eq('class_id',id).order('sort_order'),supabase.from('materials').select('id,class_id,class_subject_id,title,description,content_text,storage_path,resource_url,mime_type,file_size,created_at').eq('class_id',id).order('created_at',{ascending:false}),loadClassSubjects(id),loadClassRoutines([id])]);if(u.error)throw u.error;if(m.error)throw m.error;const assignedIds=new Set((classes.find(c=>c.id===id)?.teachingSubjects||[]).map(x=>x.id)),assigned=classRows.filter(subject=>assignedIds.has(subject.id));const subjectById=new Map(classRows.map(subject=>[subject.id,subject]));setUnits((u.data||[]).map(row=>({...row,class_subject:subjectById.get(row.class_subject_id)||null})));setMaterials((m.data||[]).map(row=>({...row,class_subject:subjectById.get(row.class_subject_id)||null})));setRoutines(r||[]);setSubjects(assigned);setSelectedSubject(current=>assigned.some(subject=>subject.id===current)?current:assigned[0]?.id||'')}catch(e){setError(e.message)}};
 useEffect(()=>{loadMyClasses(user,'teacher').then(c=>{setClasses(c);if(c[0])setSelected(c[0].id)}).catch(e=>setError(e.message))},[user?.id]);useEffect(()=>{reload(selected)},[selected,classes]);
 const syllabus=async e=>{e.preventDefault();setBusy(true);setError('');const form=e.currentTarget,f=new FormData(form);try{await createSyllabusUnit(user,{class_id:selected,class_subject_id:f.get('class_subject_id'),title:f.get('title'),description:f.get('description'),sort_order:Number(f.get('sort_order'))||0,file:f.get('file')?.size?f.get('file'):null,resource_url:f.get('resource_url')});notify('Syllabus unit and resources shared.');form.reset();await reload(selected)}catch(e){setError(e.message)}finally{setBusy(false)}};
 const upload=async e=>{e.preventDefault();setBusy(true);setError('');const form=e.currentTarget,f=new FormData(form);try{await uploadClassMaterial(user,{classId:selected,classSubjectId:selectedSubject,title:f.get('title'),description:f.get('description'),content_text:f.get('content_text'),file:f.get('file')?.size?f.get('file'):null,resource_url:f.get('resource_url')});notify('Study material or link shared with students.');form.reset();await reload(selected)}catch(e){setError(e.message)}finally{setBusy(false)}};
 const saveRoutine=async e=>{e.preventDefault();setBusy(true);const form=e.currentTarget,f=new FormData(form);try{await saveClassRoutine(user,{class_id:selected,class_subject_id:selectedSubject,weekday:Number(f.get('weekday')),starts_at:f.get('starts_at'),ends_at:f.get('ends_at'),room:f.get('room')||null});notify('Class routine saved.');form.reset();await reload(selected)}catch(e){setError(e.message)}finally{setBusy(false)}};
 const openResource=async(path,url)=>{try{if(url){window.open(url,'_blank','noopener,noreferrer');return}if(path)window.open(await downloadMaterial(path),'_blank','noopener,noreferrer')}catch(e){setError(e.message)}};
 const visibleUnits=units.filter(x=>!x.class_subject_id||x.class_subject_id===selectedSubject),visibleMaterials=materials.filter(x=>!x.class_subject_id||x.class_subject_id===selectedSubject),visibleRoutines=routines.filter(x=>x.class_subject_id===selectedSubject);
 return <><PageHeading eyebrow="SHARE WHAT HELPS THEM LEARN" title="Syllabus, materials & routine" subtitle="Upload PDF/CSV files or share trusted links with the class and subject you teach."/><section className="panel"><div className="form-row"><label>Assigned class<select value={selected} onChange={e=>setSelected(e.target.value)}>{classes.map(c=><option key={c.id} value={c.id}>{c.session?.name||'Session'} · {c.branch?.code||'Branch'} · {c.code} · {c.name}</option>)}</select></label><label>Assigned subject<select value={selectedSubject} onChange={e=>setSelectedSubject(e.target.value)}>{subjects.map(s=><option key={s.id} value={s.id}>{s.subject?.code} · {s.subject?.name} · Semester {s.semester||'—'}</option>)}</select></label></div></section>
 <div className="dashboard-columns"><form className="panel notice-compose" onSubmit={syllabus}><h3>Add syllabus unit</h3><input type="hidden" name="class_subject_id" value={selectedSubject}/><label>Unit title<input name="title" required/></label><label>Description / learning notes<textarea name="description" rows="3"/></label><label>Order<input type="number" name="sort_order" defaultValue="0"/></label><div className="form-row"><label>Attach PDF or CSV<input name="file" type="file" accept=".pdf,.csv,application/pdf,text/csv,application/vnd.ms-excel"/></label><label>Or link to reading/video<input name="resource_url" type="url" placeholder="https://…"/></label></div><small>Attachment is optional. Maximum file size: 10 MB.</small><button className="btn btn-primary" disabled={busy||!selectedSubject}>Add syllabus unit</button></form>
 <form className="panel notice-compose" onSubmit={upload}><h3>Share study material</h3><label>Title<input name="title" required/></label><label>Description<textarea name="description" rows="2"/></label><label>Notes for AI quiz generation<textarea name="content_text" rows="4" placeholder="Add lesson text so students can generate source-based quizzes"/></label><div className="form-row"><label>Upload PDF or CSV<input name="file" type="file" accept=".pdf,.csv,application/pdf,text/csv,application/vnd.ms-excel"/></label><label>Or share a link<input name="resource_url" type="url" placeholder="https://…"/></label></div><small>Upload a file or enter a link. Files up to 10 MB.</small><button className="btn btn-primary" disabled={busy||!selectedSubject}>Share material</button></form></div>
 <div className="dashboard-columns"><form className="panel notice-compose" onSubmit={saveRoutine}><h3>Schedule a weekly class</h3><div className="form-row"><label>Day<select name="weekday"><option value="1">Monday</option><option value="2">Tuesday</option><option value="3">Wednesday</option><option value="4">Thursday</option><option value="5">Friday</option><option value="6">Saturday</option><option value="0">Sunday</option></select></label><label>Room<input name="room" placeholder="Room / lab"/></label></div><div className="form-row"><label>Start time<input type="time" name="starts_at" required/></label><label>End time<input type="time" name="ends_at" required/></label></div><button className="btn btn-primary" disabled={busy||!selectedSubject}>Save routine</button></form><section className="panel table-panel"><PanelHeader title="Weekly routine"/><DataTable headers={['DAY','TIME','SUBJECT','ROOM']} rows={visibleRoutines.map(r=>[['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][r.weekday],`${r.starts_at.slice(0,5)}–${r.ends_at.slice(0,5)}`,r.class_subject?.subject?.name||'',r.room||'—'])}/></section></div>
 {error&&<p className="form-error">{error}</p>}<section className="panel table-panel"><h3>Syllabus</h3>{visibleUnits.map(x=><div className="syllabus-unit" key={x.id}><div className="unit-number">{x.sort_order}</div><div className="unit-copy"><b>{subjects.find(s=>s.id===selectedSubject)?.subject?.name||'Assigned subject'} · {x.title}</b><span>{x.description}</span></div>{(x.attachment_path||x.resource_url)&&<button className="text-action" onClick={()=>openResource(x.attachment_path,x.resource_url)}><ArrowDownToLine size={14}/> Open resource</button>}</div>)}<h3>Study materials and links</h3>{visibleMaterials.map(x=><div className="resource-row" key={x.id}><div className="resource-copy"><b>{subjects.find(s=>s.id===selectedSubject)?.subject?.name||'Assigned subject'} · {x.title}</b><span>{x.description}</span></div><span>{x.file_size?`${Math.ceil(x.file_size/1024)} KB`:x.resource_url?'Link':''}</span><button className="text-action" onClick={()=>openResource(x.storage_path,x.resource_url)}>{x.resource_url?'Open link':'Open file'} <ArrowRight size={14}/></button></div>)}</section></>;
}


function AdminTeachers({notify}){
 const[rows,setRows]=useState([]),[error,setError]=useState(''),[query,setQuery]=useState(''),[busy,setBusy]=useState('');
 const reload=()=>Promise.all([loadPendingTeachers(),listProfiles('teacher')]).then(([pending,all])=>setRows(all.map(x=>({...x,pending:pending.some(p=>p.id===x.id)})))).catch(e=>setError(e.message));
 useEffect(()=>{reload()},[]);
 const decide=async(id,yes)=>{setBusy(id);setError('');try{await approveTeacher(id,yes);notify(yes?'Teacher approved.':'Teacher account suspended.');await reload()}catch(e){setError(e.message);notify(`Teacher approval failed: ${e.message}`)}finally{setBusy('')}};
 const visible=rows.filter(x=>[x.full_name,x.email,x.mobile,x.department,x.job_title].some(v=>(v||'').toLowerCase().includes(query.toLowerCase())));
 const exportRows=()=>downloadCsv('campus-teachers.csv',['Name','Gender','Department','Job role','Email','Mobile','Address','Status','Registered'],visible.map(x=>[x.full_name,x.gender,x.department,x.job_title,x.email,x.mobile,x.address,x.account_status,x.created_at]));
 return <><PageHeading eyebrow="CAMPUS DIRECTORY" title="Teachers" subtitle="Review applications, manage verified accounts and export the directory." action={<><button className="btn btn-secondary" onClick={()=>reload()}>Refresh</button><button className="btn btn-secondary" onClick={exportRows}><ArrowDownToLine size={15}/> Export CSV</button></>}/>{error&&<p className="form-error">{error}</p>}<section className="panel table-panel"><div className="directory-tools"><label className="search-field"><Search size={16}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search name, email, department or job role"/></label><span>{rows.filter(x=>x.pending).length} pending review</span></div><DataTable headers={['TEACHER','GENDER','DEPARTMENT','JOB ROLE','EMAIL','CONTACT','STATUS','ACTION']} rows={visible.map(t=>{const status=t.pending?'pending':t.account_status;return [t.full_name,t.gender||'—',t.department||'—',t.job_title||'—',t.email,t.mobile||'—',<Tag tone={status==='active'?'green':status==='pending'?'amber':'gray'}>{status}</Tag>,t.pending?<span><button className="btn btn-primary btn-small" disabled={busy===t.id} onClick={()=>decide(t.id,true)}>{busy===t.id?'Approving…':'Approve'}</button> <button className="btn btn-secondary btn-small" disabled={busy===t.id} onClick={()=>decide(t.id,false)}>{busy===t.id?'Working…':'Decline'}</button></span>:status==='active'?<button className="btn btn-secondary btn-small" disabled={busy===t.id} onClick={()=>decide(t.id,false)}>{busy===t.id?'Working…':'Suspend'}</button>:status==='suspended'?<button className="small-outline" disabled={busy===t.id} onClick={()=>decide(t.id,true)}>{busy===t.id?'Working…':'Restore'}</button>:'—']})}/></section></>;
}

function AdminClasses({user,notify,setView}){
  const [links,setLinks]=useState([]),[classes,setClasses]=useState([]),[subjects,setSubjects]=useState([]);
  const [teacherAssignments,setTeacherAssignments]=useState([]),[pending,setPending]=useState([]);
  const [sessionId,setSessionId]=useState(''),[branchId,setBranchId]=useState('');
  const [classSemester,setClassSemester]=useState(1),[subjectIds,setSubjectIds]=useState([]),[error,setError]=useState(''),[busy,setBusy]=useState(false),[showArchived,setShowArchived]=useState(false),[editingClass,setEditingClass]=useState(null);
  const [classDraft,setClassDraft]=useState({});
  const reload=async()=>{
    try{
      const [sessionLinks,classRows,assignmentRows]=await Promise.all([listSessionBranchLinks(),loadMyClasses(user,'admin',{includeArchived:showArchived}),loadTeacherAssignments()]);
      const [assignments,requests]=await Promise.all([
        Promise.resolve(assignmentRows),
        loadPendingClassMemberships(classRows.filter(c=>!c.is_archived).map(c=>c.id))
      ]);
      setLinks(sessionLinks);setClasses(classRows);
      setTeacherAssignments(assignments);setPending(requests);
      if(!sessionId)setSessionId(sessionLinks.find(x=>x.session?.is_active)?.session_id||sessionLinks[0]?.session_id||'');
    }catch(e){setError(e.message)}
  };
  useEffect(()=>{reload()},[showArchived]);
  const sessions=[...new Map(links.filter(x=>x.session?.is_active).map(x=>[x.session_id,x.session])).values()];
  const availableBranches=[...new Map(links.filter(x=>x.session_id===sessionId&&x.branch?.is_active).map(x=>[x.branch_id,x.branch])).values()];
  const currentSemester=links.find(x=>x.session_id===sessionId&&x.branch_id===branchId)?.current_semester||1;
  useEffect(()=>{if(!availableBranches.some(x=>x.id===branchId))setBranchId(availableBranches[0]?.id||'')},[sessionId,links]);
  useEffect(()=>{
    let active=true;setSubjectIds([]);
    if(!branchId||!sessionId){setSubjects([]);return()=>{active=false}}
    setSubjects([]);
    listSessionBranchSubjects(sessionId,branchId).then(rows=>{
      if(active){
        setSubjects(rows);
        const semester=links.find(x=>x.session_id===sessionId&&x.branch_id===branchId)?.current_semester||1;
        setClassSemester(rows.some(x=>Number(x.semester)===Number(semester))?Number(semester):Number(rows[0]?.semester||semester));
      }
    }).catch(e=>{if(active)setError(e.message)});
    return()=>{active=false};
  },[branchId,sessionId,links]);
  const semesterSubjects=subjects.filter(s=>Number(s.semester)===Number(classSemester));
  const submit=async e=>{
    e.preventDefault();setBusy(true);setError('');
    const form=e.currentTarget,f=new FormData(form);
    try{
      if(!subjectIds.length)throw new Error('Select at least one subject for this class.');
      await createClass(user,{name:f.get('name'),code:f.get('code'),department:availableBranches.find(x=>x.id===branchId)?.name||'',branch_id:branchId,academic_session_id:sessionId,subject_ids:subjectIds,course_level:f.get('course_level'),term:`Semester ${classSemester}`,description:f.get('description')});
      notify('Class created. Students can now request to join using its class code.');form.reset();setSubjectIds([]);await reload();
    }catch(e){setError(e.message)}finally{setBusy(false)}
  };
  const decideMembership=async(request,approved)=>{
    setBusy(true);setError('');
    try{await reviewMembership(request.class_id,request.student_id,user.id,approved);notify(approved?'Student approved for this class.':'Class request declined.');await reload()}
    catch(e){setError(e.message)}finally{setBusy(false)}
  };
  const beginClassEdit=row=>{setEditingClass(row);setClassDraft({name:row.name,code:row.code,course_level:row.course_level||'',term:row.term||'',description:row.description||''})};
  const saveClassEdit=async e=>{e.preventDefault();if(!editingClass)return;setBusy(true);setError('');try{const value=String(classDraft.term||'').trim(),semester=value.match(/^semester\s*(\d{1,2})$/i);if(value&&!semester)throw new Error('Use the format “Semester 1” for the class term.');if(semester){const number=Number(semester[1]);if(number<1||number>12)throw new Error('Choose a semester from 1 to 12.');const subjectRows=await loadClassSubjects(editingClass.id);if(subjectRows.some(x=>Number(x.semester)!==number))throw new Error('A subject in this class belongs to a different semester. Update its batch curriculum first.');}await updateClassDetails(editingClass.id,{name:classDraft.name.trim(),code:classDraft.code.trim().toUpperCase(),course_level:classDraft.course_level.trim()||null,term:value||null,description:classDraft.description.trim()||null});notify('Class details updated across campus workspaces.');setEditingClass(null);await reload()}catch(e){setError(e.code==='23505'?'That class code is already used in this batch and branch.':e.message)}finally{setBusy(false)}};
  const archiveClass=async row=>{if(!window.confirm('Archive “'+row.name+'”? It will disappear from student and teacher active lists while attendance and learning history remain. Reassign subject teachers if you later restore it.'))return;setBusy(true);setError('');try{await setClassArchived(row.id,true);notify('Class archived. History is preserved and teacher links were removed.');await reload()}catch(e){setError(e.message)}finally{setBusy(false)}};
  const restoreClass=async row=>{setBusy(true);setError('');try{await setClassArchived(row.id,false);notify('Class restored. Reassign its subject teachers to reopen the teacher workspace.');await reload()}catch(e){setError(e.message)}finally{setBusy(false)}};
  return <>
    <PageHeading eyebrow="CAMPUS CLASSROOMS" title="Classes & batches" subtitle="Create classes from the selected session, branch and semester curriculum. Assign subject teachers in Teaching assignments." action={<button type="button" className="btn btn-secondary" disabled={busy} onClick={reload}>Refresh</button>}/>
    <form className="panel create-class-panel" onSubmit={submit}>
      <PanelHeader title="Create class / batch" subtitle="Choose the academic batch and branch first; only that cohort’s subjects will appear."/>
      <div className="form-row"><label>Academic session<select value={sessionId} onChange={e=>setSessionId(e.target.value)} required><option value="">Select active session</option>{sessions.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label><label>Branch<select value={branchId} onChange={e=>setBranchId(e.target.value)} required><option value="">Select branch linked to this session</option>{availableBranches.map(x=><option key={x.id} value={x.id}>{x.code} · {x.name}</option>)}</select></label></div>
      <fieldset className="subject-choice-list"><legend>Semester {classSemester} subjects taught in this class</legend>{semesterSubjects.length?semesterSubjects.map(s=><label key={s.id}><input type="checkbox" checked={subjectIds.includes(s.id)} onChange={e=>setSubjectIds(old=>e.target.checked?[...old,s.id]:old.filter(id=>id!==s.id))}/><span>{s.code} · {s.name}</span></label>):<small>No subjects mapped to this semester yet. Add them in Academic sessions.</small>}</fieldset>
      <div className="form-row"><label>Class / batch name<input name="name" required placeholder="e.g. CSE Year 2 · Section A"/></label><label>Class code<input name="code" required maxLength="16" placeholder="e.g. CSE2A"/></label></div>
      <div className="form-row"><label>Year / level<input name="course_level" placeholder="Year 2"/></label><label>Semester<select name="term" value={classSemester} onChange={e=>{setClassSemester(Number(e.target.value));setSubjectIds([])}}>{[...new Set(subjects.map(s=>Number(s.semester)))].sort((a,b)=>a-b).map(n=><option key={n} value={n}>Semester {n}</option>)}</select></label></div>
      <label>Class note<input name="description" placeholder="Optional class details"/></label>
      {!sessions.length&&<p className="form-error">Create an active academic session and link at least one branch to it in Academic sessions.</p>}
      {error&&<p className="form-error">{error}</p>}
      <button className="btn btn-primary" disabled={busy||!sessions.length||!branchId||!semesterSubjects.length}>{busy?'Creating…':'Create class'}</button>
    </form>
    <section className="panel table-panel"><PanelHeader title="Class admission requests" subtitle="Review student requests for classes in this campus."/>
      {pending.length?<DataTable headers={['STUDENT','REGISTRATION · ROLL','CLASS','REQUESTED','ACTION']} rows={pending.map(request=>[
        <div><b>{request.student?.full_name||'Student'}</b><br/><small>{request.student?.email||''} · {request.student?.mobile||'No phone'}</small></div>,
        <div><b>{request.registration_number||'—'}</b><br/><small>Roll: {request.roll_number||'—'}</small></div>,
        [request.class?.session?.name,request.class?.branch?.code,request.class?.code,request.class?.name,request.class?.term].filter(Boolean).join(' · '),
        request.requested_at?new Date(request.requested_at).toLocaleDateString('en-IN'):'—',
        <div className="class-actions"><button className="btn btn-primary btn-small" disabled={busy} onClick={()=>decideMembership(request,true)}>Approve</button><button className="small-outline" disabled={busy} onClick={()=>decideMembership(request,false)}>Decline</button></div>
      ])}/>:<div className="empty-state compact-empty"><b>No class admission requests</b><span>Requests from campus-approved students will appear here and in the assigned teacher’s My Classes page.</span></div>}
    </section>
    {editingClass&&<form className="panel notice-compose" onSubmit={saveClassEdit}><h3>Edit class / batch</h3><p className="form-note">Session and branch stay fixed after creation so class members, attendance and subject history cannot be detached accidentally.</p><div className="form-row"><label>Class name<input value={classDraft.name||''} required onChange={e=>setClassDraft(d=>({...d,name:e.target.value}))}/></label><label>Class code<input value={classDraft.code||''} required maxLength="16" onChange={e=>setClassDraft(d=>({...d,code:e.target.value}))}/></label></div><div className="form-row"><label>Year / level<input value={classDraft.course_level||''} onChange={e=>setClassDraft(d=>({...d,course_level:e.target.value}))}/></label><label>Semester / term<input value={classDraft.term||''} placeholder="Semester 1" onChange={e=>setClassDraft(d=>({...d,term:e.target.value}))}/></label></div><label>Class note<input value={classDraft.description||''} onChange={e=>setClassDraft(d=>({...d,description:e.target.value}))}/></label><div className="class-actions"><button className="btn btn-primary" disabled={busy}>Save class details</button><button type="button" className="btn btn-secondary" onClick={()=>setEditingClass(null)}>Cancel</button></div></form>}
    <section className="panel table-panel"><PanelHeader title={showArchived?'Campus classes and archived history':'Active campus classes'} subtitle={`${classes.length} ${showArchived?'class record':'active class'}${classes.length===1?'':'s'} · exact subject assignments are shared across admin, teacher and student workspaces`}/>{error&&<p className="form-error">{error}</p>}<label className="form-note"><input type="checkbox" checked={showArchived} onChange={e=>setShowArchived(e.target.checked)}/> Include archived classes</label>{classes.length?<DataTable headers={['CLASS / BATCH','CODE','BRANCH','SESSION','SEMESTER','SUBJECT · TEACHER']} rows={classes.map(c=>{
      const assigned=teacherAssignments.filter(x=>x.class_id===c.id);
      return [c.name,c.code,links.find(x=>x.branch_id===c.branch_id)?.branch?.name||c.department||'—',c.session?.name||links.find(x=>x.session_id===c.academic_session_id)?.session?.name||'—',c.term||c.course_level||'—',
        <div className="assigned-teacher-list">{assigned.map(a=><div className="assigned-teacher" key={`${a.class_subject_id}:${a.teacher_id}`}><span><b>{a.subject?.code||a.subject?.name||'Subject'}</b><small>Semester {a.semester||'—'} · {a.teacher?.full_name||a.teacher?.email||'Teacher'}</small></span></div>)}{!assigned.length&&<small>No subject teachers assigned yet.</small>}<button type="button" className="text-action" onClick={()=>setView?.('Teaching assignments')}>Manage subject assignments <ArrowRight size={14}/></button><div className="class-actions"><button type="button" className="btn btn-secondary btn-small" onClick={()=>beginClassEdit(c)}>Edit</button>{c.is_archived?<button type="button" className="small-outline" disabled={busy} onClick={()=>restoreClass(c)}>Restore</button>:<button type="button" className="btn btn-danger btn-small" disabled={busy} onClick={()=>archiveClass(c)}>Archive</button>}</div></div>
      ];
    })}/>:<div className="empty-state compact-empty"><b>{showArchived?'No class records found':'No active classes in this campus'}</b><span>{showArchived?'Create a class under Classes & batches to start a new batch.':'Create one from an active academic batch, linked branch and semester curriculum in Classes & batches.'}</span></div>}</section>
  </>;
}
function AdminDirectory({view,notify}){const[rows,setRows]=useState([]),[error,setError]=useState('');useEffect(()=>{(async()=>{try{setRows(await listProfiles('student'))}catch(e){setError(e.message)}})()},[view]);return <><PageHeading eyebrow="CAMPUS DIRECTORY" title={view} subtitle="Find students and review their campus profile."/>{error&&<p className="form-error">{error}</p>}<section className="panel table-panel"><DataTable headers={['STUDENT','REGISTRATION','EMAIL','STATUS']} rows={rows.map(s=>[s.full_name,s.campus_id||'—',s.email,<Tag tone={s.account_status==='active'?'green':'amber'}>{s.account_status}</Tag>])}/></section></>}

function AdminAttendance({notify}){
  const [rows,setRows]=useState([]),[classes,setClasses]=useState([]),[error,setError]=useState(''),[classId,setClassId]=useState(''),[from,setFrom]=useState(''),[to,setTo]=useState(''),[status,setStatus]=useState('all');
  useEffect(()=>{(async()=>{try{
    const {data:classRows,error:ce}=await supabase.from('classes').select('id,name,code,branch:branches!classes_branch_id_fkey(name,code,is_active)').eq('is_archived',false).eq('branch.is_active',true).order('code');if(ce)throw ce;setClasses(classRows||[]);
    const {data:sessions,error:se}=await supabase.from('attendance_sessions').select('id,class_id,session_date,state,note,class:classes(name,code,branch:branches(name,code))').order('session_date',{ascending:false}).limit(1000);if(se)throw se;
    const ids=(sessions||[]).map(x=>x.id);const {data:records,error:re}=ids.length?await supabase.from('attendance_records').select('session_id,student_id,status,student:profiles!attendance_records_student_id_fkey(full_name,email)').in('session_id',ids):{data:[],error:null};if(re)throw re;
    const grouped=new Map();for(const record of records||[]){const entry=grouped.get(record.session_id)||[];entry.push(record);grouped.set(record.session_id,entry)}
    setRows((sessions||[]).map(s=>{const marks=grouped.get(s.id)||[];const present=marks.filter(x=>['present','late'].includes(x.status)).length;return {...s,total:marks.length,present,absent:marks.filter(x=>x.status==='absent').length,excused:marks.filter(x=>x.status==='excused').length,percent:marks.length?Math.round(present/marks.length*100):null,records:marks}}));
  }catch(e){setError(e.message)}})()},[]);
  const filtered=rows.filter(x=>(!classId||x.class_id===classId)&&(!from||x.session_date>=from)&&(!to||x.session_date<=to)&&(status==='all'||(status==='suspended'?x.state==='suspended':x.state!=='suspended')));
  const studentRows=new Map();for(const report of filtered){for(const r of report.records){const key=r.student_id+'|'+report.class_id;const row=studentRows.get(key)||{name:r.student?.full_name||'',email:r.student?.email||'',className:(report.class?.code||'')+' · '+(report.class?.name||''),attended:0,total:0};row.total++;if(['present','late'].includes(r.status))row.attended++;studentRows.set(key,row)}}
  const studentSummary=[...studentRows.values()].map(x=>({...x,percent:Math.round(x.attended/x.total*100)})).sort((a,b)=>a.percent-b.percent);
  const exportSessions=()=>downloadCsv('campus-attendance-sessions.csv',['Date','Branch','Class','State','Present or late','Absent','Excused','Attendance %','Note'],filtered.map(x=>[x.session_date,x.class?.branch?.name||'',(x.class?.code||'')+' · '+(x.class?.name||''),x.state,x.present,x.absent,x.excused,x.percent==null?'':x.percent+'%',x.note||'']));
  const exportStudents=()=>downloadCsv('campus-attendance-students.csv',['Student','Email','Branch and class','Present or late','Sessions marked','Attendance %'],studentSummary.map(x=>[x.name,x.email,x.className,x.attended,x.total,x.percent+'%']));
  return <><PageHeading eyebrow="CAMPUS-WIDE PICTURE" title="Attendance reports" subtitle="Filter class attendance, identify low attendance and export a report." action={<div className="heading-actions"><button className="btn btn-secondary" onClick={exportSessions}><ArrowDownToLine size={15}/> Sessions CSV</button><button className="btn btn-secondary" onClick={exportStudents}><Users size={15}/> Students CSV</button><button className="btn btn-secondary" onClick={()=>window.print()}><FileText size={15}/> Print / PDF</button></div>}/>
    <section className="panel attendance-controls"><div className="form-row"><label>Class<select value={classId} onChange={e=>setClassId(e.target.value)}><option value="">All campus classes</option>{classes.map(c=><option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}</select></label><label>From<input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>To<input type="date" value={to} onChange={e=>setTo(e.target.value)}/></label><label>Sessions<select value={status} onChange={e=>setStatus(e.target.value)}><option value="all">Held and suspended</option><option value="held">Held only</option><option value="suspended">Suspended days</option></select></label></div></section>
    {error&&<p className="form-error">{error}</p>}<section className="panel table-panel"><PanelHeader title="Class sessions" subtitle={filtered.length+' sessions · suspended days are excluded from attendance percentages'}/><DataTable headers={['DATE','BRANCH · CLASS','PRESENT / LATE','ABSENT','EXCUSED','ATTENDANCE','SESSION']} rows={filtered.map(x=>[x.session_date,(x.class?.branch?.code||'')+' · '+(x.class?.code||'')+' '+(x.class?.name||''),x.state==='suspended'?'—':x.present+' / '+x.total,x.state==='suspended'?'—':x.absent,x.state==='suspended'?'—':x.excused,x.state==='suspended'||x.percent==null?'—':x.percent+'%',<Tag tone={x.state==='suspended'?'gray':'green'}>{x.state==='suspended'?'Suspended':'Recorded'}</Tag>])}/></section>
    <section className="panel table-panel"><PanelHeader title="Student attendance summary" subtitle="Students with the lowest recorded attendance appear first"/><DataTable headers={['STUDENT','EMAIL','CLASS','PRESENT / LATE','MARKED SESSIONS','ATTENDANCE']} rows={studentSummary.map(x=>[x.name,x.email,x.className,x.attended+' / '+x.total,x.total,<span className={x.percent<75?'attendance-low':'attendance-ok'}>{x.percent}%</span>])}/></section>
  </>;
}

function AdminBranches({user,notify,embedded=false}){
  const [branches,setBranches]=useState([]),[editing,setEditing]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const reload=async()=>{try{setBranches(await listBranches({includeInactive:true}))}catch(e){setError(e.message)}};
  useEffect(()=>{reload()},[]);
  const save=async e=>{e.preventDefault();setBusy(true);setError('');const f=new FormData(e.currentTarget),fields={name:String(f.get('name')||'').trim(),code:String(f.get('code')||'').trim().toUpperCase(),description:String(f.get('description')||'').trim()||null};try{if(editing){await updateBranch(editing.id,fields);notify('Branch details updated in all linked academic batches.')}else{await createBranch(user,fields);notify('Branch created. Add it to existing batches from the cohort list above.')}setEditing(null);await reload()}catch(e){setError(e.code==='23505'?'That branch code is already in use.':e.message)}finally{setBusy(false)}};
  const remove=async row=>{setBusy(true);setError('');try{const [c,e,l,s]=await Promise.all([supabase.from('classes').select('id',{count:'exact',head:true}).eq('branch_id',row.id),supabase.from('campus_enrollments').select('id',{count:'exact',head:true}).eq('branch_id',row.id),supabase.from('session_branches').select('branch_id',{count:'exact',head:true}).eq('branch_id',row.id),supabase.from('subjects').select('id',{count:'exact',head:true}).eq('branch_id',row.id)]);for(const result of [c,e,l,s])if(result.error)throw result.error;const dependents=(c.count||0)+(e.count||0)+(l.count||0)+(s.count||0);if(dependents){if(!window.confirm('This branch is connected to '+(c.count||0)+' classes, '+(e.count||0)+' student enrollments, '+(l.count||0)+' batch cohorts and '+(s.count||0)+' subjects. Archive it to preserve academic history and remove it from new enrollment?'))return;const {data,error}=await supabase.from('branches').update({is_active:false}).eq('id',row.id).select('id').maybeSingle();if(error)throw error;if(!data)throw new Error('Branch was not archived. Refresh and retry.');notify('Branch archived across the campus. Its classes and history are hidden from active workspaces.')}else{if(!window.confirm('Permanently delete unused branch '+row.code+'?'))return;const {data,error}=await supabase.from('branches').delete().eq('id',row.id).select('id').maybeSingle();if(error)throw error;if(!data)throw new Error('Branch was not deleted. Refresh and retry.');notify('Unused branch deleted.')}await reload()}catch(e){setError(e.message)}finally{setBusy(false)}};
  const restore=async row=>{setBusy(true);setError('');try{const {data,error}=await supabase.from('branches').update({is_active:true}).eq('id',row.id).select('id').maybeSingle();if(error)throw error;if(!data)throw new Error('Branch was not restored.');notify('Branch restored. Add it to any batches created while it was archived.');await reload()}catch(e){setError(e.message)}finally{setBusy(false)}};
  return <section className="panel table-panel"><PanelHeader title="Branch catalog" subtitle="Create and edit campus branches here; cohort-specific subject setup stays in the batch workflow."/><form key={editing?.id||'new-branch'} className="form-row" onSubmit={save}><label>Branch name<input name="name" required defaultValue={editing?.name||''} placeholder="Computer Science & Engineering"/></label><label>Branch code<input name="code" required maxLength="16" defaultValue={editing?.code||''} placeholder="CSE"/></label><label>Description<input name="description" defaultValue={editing?.description||''} placeholder="Optional"/></label><div className="class-actions"><button className="btn btn-primary" disabled={busy}>{busy?'Saving…':editing?'Save branch':'Create branch'}</button>{editing&&<button type="button" className="btn btn-secondary" onClick={()=>setEditing(null)}>Cancel</button>}</div></form>{error&&<p className="form-error">{error}</p>}<DataTable headers={['BRANCH','CODE','STATUS','ACTIONS']} rows={branches.map(row=>[row.name,row.code,<Tag tone={row.is_active?'green':'gray'}>{row.is_active?'Active':'Archived'}</Tag>,<div className="class-actions"><button className="btn btn-secondary btn-small" disabled={busy} onClick={()=>setEditing(row)}>Edit</button>{row.is_active?<button className="btn btn-danger btn-small" disabled={busy} onClick={()=>remove(row)}>Delete / archive</button>:<button className="small-outline" disabled={busy} onClick={()=>restore(row)}>Restore</button>}</div>])}/></section>;
}
function AdminTeachingAssignments({user,notify,setView}){
  const [links,setLinks]=useState([]),[classes,setClasses]=useState([]),[teachers,setTeachers]=useState([]),[rows,setRows]=useState([]);
  const [sessionId,setSessionId]=useState(''),[branchId,setBranchId]=useState(''),[classId,setClassId]=useState(''),[classSubjects,setClassSubjects]=useState([]),[classSubjectId,setClassSubjectId]=useState(''),[teacherId,setTeacherId]=useState('');
  const [error,setError]=useState(''),[busy,setBusy]=useState(false);
  const reload=async()=>{
    const [sessionRows,classRows,teacherRows,assignmentRows]=await Promise.all([listSessionBranchLinks(),loadMyClasses(user,'admin'),listProfiles('teacher'),loadTeacherAssignments()]);
    setLinks(sessionRows);setClasses(classRows);setTeachers(teacherRows.filter(t=>t.account_status==='active'));setRows(assignmentRows);
    setSessionId(current=>sessionRows.some(x=>x.session_id===current)?current:(sessionRows.find(x=>x.session?.is_active)?.session_id||sessionRows[0]?.session_id||''));
  };
  useEffect(()=>{reload().catch(e=>setError(e.message))},[]);
  const sessions=[...new Map(links.map(x=>[x.session_id,x.session])).values()];
  const availableBranches=[...new Map(links.filter(x=>x.session_id===sessionId&&x.branch?.is_active).map(x=>[x.branch_id,x.branch])).values()];
  const cohortClasses=classes.filter(c=>c.academic_session_id===sessionId&&c.branch_id===branchId);
  const selectedClass=cohortClasses.find(c=>c.id===classId);
  useEffect(()=>{if(!availableBranches.some(b=>b.id===branchId))setBranchId(availableBranches[0]?.id||'')},[sessionId,links]);
  useEffect(()=>{if(!cohortClasses.some(c=>c.id===classId))setClassId(cohortClasses[0]?.id||'')},[sessionId,branchId,classes]);
  useEffect(()=>{
    let live=true;
    setClassSubjects([]);setClassSubjectId('');
    if(!classId)return()=>{live=false};
    loadClassSubjects(classId).then(items=>{if(live){setClassSubjects(items);setClassSubjectId(items[0]?.id||'')}}).catch(e=>{if(live)setError(e.message)});
    return()=>{live=false};
  },[classId]);
  const assign=async()=>{
    if(!classId||!classSubjectId||!teacherId){setError('Choose a session, branch, class, subject and verified teacher.');return}
    setBusy(true);setError('');
    try{
      await assignTeacherToClassSubject({classId,classSubjectId,teacherId,adminId:user.id});
      notify('Teacher assigned to this class and subject. The teacher now sees this class in their workspace.');
      setTeacherId('');
      await reload();
    }catch(e){setError(e.message);notify('Teacher assignment failed: '+e.message)}finally{setBusy(false)}
  };
  const unassign=async row=>{
    setBusy(true);setError('');
    try{await unassignTeacherFromClassSubject({classId:row.class_id,classSubjectId:row.class_subject_id,teacherId:row.teacher_id});notify('Teacher removed from this class subject.');await reload()}
    catch(e){setError(e.message)}finally{setBusy(false)}
  };
  const visibleRows=rows.filter(row=>row.class?.academic_session_id===sessionId&&row.class?.branch_id===branchId);
  return <>
    <PageHeading eyebrow="SESSION · BRANCH · CLASS · SUBJECT" title="Teaching assignments" subtitle="Assign each verified teacher to the exact class and semester subject they teach." action={<button type="button" className="btn btn-secondary" disabled={busy} onClick={()=>reload().catch(e=>setError(e.message))}>Refresh</button>}/>
    <section className="panel notice-compose">
      <PanelHeader title="Assign a class subject" subtitle="This assignment immediately updates the teacher’s classes, attendance, student approvals, materials, assignments and profile."/>
      <div className="form-row">
        <label>Academic session<select value={sessionId} onChange={e=>setSessionId(e.target.value)}><option value="">Select session</option>{sessions.map(x=><option key={x.id} value={x.id}>{x.name}{x.is_active?'':' · past session'}</option>)}</select></label>
        <label>Branch<select value={branchId} onChange={e=>setBranchId(e.target.value)}><option value="">Select branch</option>{availableBranches.map(x=><option key={x.id} value={x.id}>{x.code} · {x.name}</option>)}</select></label>
      </div>
      {!cohortClasses.length?<div className="empty-state compact-empty"><b>No classes in this session and branch yet.</b><span>Create the class and its semester subjects first. Assignments will then be available here.</span><button type="button" className="btn btn-secondary" onClick={()=>setView('Classes')}>Open Classes</button></div>:<>
        <div className="form-row">
        <label>Class / batch<select value={classId} onChange={e=>setClassId(e.target.value)}>{cohortClasses.map(c=><option key={c.id} value={c.id}>{c.code} · {c.name} · {c.term||c.course_level||'Class'}</option>)}</select></label>
          <label>Semester / term<input value={selectedClass?.term||selectedClass?.course_level||'—'} readOnly/></label>
        </div>
        <div className="form-row">
          <label>Subject in this class<select value={classSubjectId} onChange={e=>setClassSubjectId(e.target.value)}><option value="">Choose subject</option>{classSubjects.map(x=><option key={x.id} value={x.id}>{x.subject?.code} · {x.subject?.name} · Semester {x.semester||'—'}</option>)}</select></label>
          <label>Verified teacher<select value={teacherId} onChange={e=>setTeacherId(e.target.value)}><option value="">Choose teacher</option>{teachers.map(t=><option key={t.id} value={t.id}>{t.full_name} · {t.email}</option>)}</select></label>
        </div>
        {!classSubjects.length&&<p className="form-note">No subjects are assigned to this class yet. Add its semester curriculum in Classes first.</p>}
        {error&&<p className="form-error">{error}</p>}
        <button type="button" className="btn btn-primary" disabled={busy||!classSubjectId||!teacherId} onClick={assign}>{busy?'Saving assignment…':'Assign teacher to subject'}</button>
      </>}
      {error&&cohortClasses.length===0&&<p className="form-error">{error}</p>}
    </section>
    <section className="panel table-panel">
      <PanelHeader title="Assignments for this session and branch" subtitle="Removing an assignment revokes only this teacher’s access to this class subject."/>
      {visibleRows.length?<DataTable headers={['CLASS / TERM','SUBJECT','TEACHER','ACTION']} rows={visibleRows.map(row=>[
        <div><b>{row.class?.code} · {row.class?.name}</b><br/><small>{row.session?.name||'Session'} · {row.branch?.code||'Branch'} · {row.class?.term||'Class'}</small></div>,
        `${row.subject?.code||''} · ${row.subject?.name||''} · Semester ${row.semester||'—'}`,
        <div><b>{row.teacher?.full_name||'Teacher'}</b><br/><small>{row.teacher?.email||''}</small></div>,
        <button type="button" className="btn btn-secondary btn-small" disabled={busy} onClick={()=>unassign(row)}>Unassign</button>
      ])}/>:<div className="empty-state compact-empty"><b>No teacher assignments in this session and branch.</b><span>Choose a class above to assign a teacher to one of its listed semester subjects.</span></div>}
    </section>
  </>;
}
function ProfileDetail({label,value}){return <div className="profile-detail"><span>{label}</span><b>{value||"Not provided"}</b></div>}

function SettingsView({notify,user,profile,role,setProfile}){
  const [editing,setEditing]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const student=profile?.enrollment, campus=role==="admin"?profile?.managedCampus:student?.campus;
  const assigned=(profile?.teachingAssignments||[]).map(x=>`${x.session?.name||"Session"} · ${x.branch?.code||x.branch?.name||"Branch"} · ${x.class?.code||x.class?.name||"Class"} · Sem ${x.semester||"—"} · ${x.subject?.name||x.subject?.code||"Subject"}`).join(", ");
  const save=async e=>{
    e.preventDefault();setBusy(true);setError("");
    const form=new FormData(e.currentTarget);
    const update={
      full_name:String(form.get("full_name")||"").trim(),
      mobile:String(form.get("mobile")||"").trim()||null,
      gender:String(form.get("gender")||"").trim()||null,
      address:String(form.get("address")||"").trim()||null,
    };
    if(role==="teacher"){
      update.department=String(form.get("department")||"").trim()||null;
      update.job_title=String(form.get("job_title")||"").trim()||null;
    }
    try{
      const {data,error}=await supabase.from("profiles").update(update).eq("id",user.id).select("id,role,account_status,full_name,email,mobile,gender,address,department,job_title,campus_id").single();
      if(error)throw error;
      setProfile?.(current=>({...current,...data}));
      notify("Your profile was updated.");setEditing(false);
    }catch(e){setError(e.message)}finally{setBusy(false)}
  };
  return <>
    <PageHeading eyebrow="YOUR SPACE, YOUR WAY" title="Profile & settings" subtitle="Your profile shows the details relevant to your campus role."/>
    <section className="panel settings-profile">
      <div className="avatar avatar-blue avatar-large">{(profile?.full_name||user?.user_metadata?.full_name||"MC").split(" ").map(x=>x[0]).join("").slice(0,2).toUpperCase()}</div>
      <div className="profile-heading"><span className="eyebrow">{roles[role]||"Campus"} profile</span><h2>{profile?.full_name||user?.user_metadata?.full_name||"Campus member"}</h2><p>{profile?.email||user?.email||"Email unavailable"} · {profile?.account_status||"Account status unavailable"}</p></div>
      <button className="btn btn-secondary" onClick={()=>{setError("");setEditing(x=>!x)}}>{editing?"Cancel":"Edit profile"}</button>
    </section>
    <section className="panel profile-details">
      <PanelHeader title={role==="student"?"Student details":role==="teacher"?"Teacher details":role==="admin"?"Campus administrator details":"Platform administrator details"} subtitle={role==="student"?"College identity and enrollment are managed with your campus registration.":role==="teacher"?"Your teaching profile and assigned academic areas.":role==="admin"?"Your campus access and contact information.":"Your platform access and contact information."}/>
      <div className="profile-details-grid">
        <ProfileDetail label="Full name" value={profile?.full_name}/>
        <ProfileDetail label="Email" value={profile?.email||user?.email}/>
        <ProfileDetail label="Contact number" value={profile?.mobile}/>
        <ProfileDetail label="Gender" value={profile?.gender}/>
        <ProfileDetail label="Address" value={profile?.address}/>
        {role==="student"&&<><ProfileDetail label="College registration number" value={student?.college_registration_number||profile?.college_registration_number}/><ProfileDetail label="College roll number" value={student?.college_roll_number||profile?.college_roll_number}/><ProfileDetail label="Campus student code" value={student?.student_code||profile?.campus_id}/><ProfileDetail label="Branch" value={student?.branch?(`${student.branch.code} · ${student.branch.name}`):null}/><ProfileDetail label="Academic session" value={student?.session?.name}/><ProfileDetail label="Campus" value={student?.campus?(`${student.campus.name} · ${student.campus.campus_code}`):null}/><ProfileDetail label="Enrollment status" value={student?.status}/></>}
        {role==="teacher"&&<><ProfileDetail label="Department" value={profile?.department}/><ProfileDetail label="Job role / designation" value={profile?.job_title}/><ProfileDetail label="Assigned session · branch · class · subject" value={assigned}/></>}
        {role==="admin"&&<><ProfileDetail label="Campus name" value={campus?.name}/><ProfileDetail label="Campus ID" value={campus?.campus_code||profile?.campus_id}/><ProfileDetail label="Campus address" value={campus?.address}/><ProfileDetail label="Access role" value="Campus administrator"/></>}
        {role==="platform_admin"&&<ProfileDetail label="Access role" value="Platform administrator"/>}
      </div>
      {role==="student"&&<p className="profile-note"><LockKeyhole size={13}/> Registration number, branch and session are verified by campus administration.</p>}
    </section>
    {editing&&<form className="panel notice-compose profile-edit" onSubmit={save}>
      <h3>Edit personal details</h3>
      <div className="form-row"><label>Full name<input name="full_name" maxLength="120" required defaultValue={profile?.full_name||user?.user_metadata?.full_name||""}/></label><label>Email<input value={profile?.email||user?.email||""} disabled readOnly/></label></div>
      <div className="form-row"><label>Contact number<input name="mobile" inputMode="tel" maxLength="40" defaultValue={profile?.mobile||""}/></label><label>Gender<select name="gender" defaultValue={profile?.gender||""}><option value="">Choose / prefer not to say</option><option>Woman</option><option>Man</option><option>Non-binary</option><option>Prefer not to say</option></select></label></div>
      <label>Address<input name="address" autoComplete="street-address" maxLength="240" defaultValue={profile?.address||""}/></label>
      {role==="teacher"&&<div className="form-row"><label>Department<input name="department" maxLength="120" defaultValue={profile?.department||""}/></label><label>Job role / designation<input name="job_title" maxLength="120" placeholder="e.g. Assistant Professor" defaultValue={profile?.job_title||""}/></label></div>}
      {error&&<p className="form-error">{error}</p>}
      <button className="btn btn-primary" disabled={busy||!user}>{busy?"Saving…":"Save profile"}</button>
    </form>}
    <div className="settings-grid"><section className="panel settings-card"><div className="settings-icon"><ShieldCheck size={19}/></div><h3>Account & privacy</h3><p>Your email is managed by campus sign-in. For account access or a detail correction, contact your campus administrator.</p><button className="text-action" onClick={()=>notify("For account access or privacy requests, send a message to your campus support inbox.")}>Campus support <ArrowRight size={14}/></button></section><section className="panel settings-card"><div className="settings-icon settings-ai"><Sparkles size={19}/></div><h3>Campus Buddy</h3><p>Study help uses campus learning information you are permitted to access.</p><button className="text-action" onClick={()=>notify("Campus Buddy is available from the Ask Campus Buddy panel.")}>Open study helper <ArrowRight size={14}/></button></section></div>
  </>;
}

function CampusRoutines(){
 const[rows,setRows]=useState([]),[error,setError]=useState(''),[search,setSearch]=useState('');
 useEffect(()=>{loadCampusRoutines().then(setRows).catch(e=>setError(e.message))},[]);
 const days=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
 const reports=rows.map(row=>({...row,conflict:rows.some(other=>other.id!==row.id&&other.weekday===row.weekday&&row.starts_at<other.ends_at&&row.ends_at>other.starts_at&&(row.teacher_id===other.teacher_id||(row.room&&row.room.toLowerCase()===(other.room||'').toLowerCase())))}));
 const visible=reports.filter(x=>[x.teacher?.full_name,x.class?.name,x.class?.code,x.subject?.name,x.room].some(v=>(v||'').toLowerCase().includes(search.toLowerCase())));
 const exportRows=()=>downloadCsv('campus-routines.csv',['Day','Start','End','Session','Branch','Class','Subject','Semester','Teacher','Room','Conflict'],visible.map(x=>[days[x.weekday],x.starts_at,x.ends_at,x.class?.session?.name,x.class?.branch?.name,(x.class?.code||'')+' · '+(x.class?.name||''),x.class_subject?.subject?.name,x.class_subject?.semester,x.teacher?.full_name,x.room,x.conflict?'Check schedule':'']));
 return <><PageHeading eyebrow="CAMPUS OPERATIONS" title="Class routines" subtitle="View the weekly timetable and catch teacher or room overlaps." action={<button className="btn btn-secondary" onClick={exportRows}><ArrowDownToLine size={15}/> Export CSV</button>}/>{error&&<p className="form-error">{error}</p>}<section className="panel table-panel"><div className="directory-tools"><label className="search-field"><Search size={16}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search teacher, session, branch, class, subject or room"/></label><span>{reports.filter(x=>x.conflict).length} overlapping entries</span></div><DataTable headers={['DAY','TIME','SESSION · BRANCH · CLASS','SUBJECT · SEMESTER','TEACHER','ROOM','SCHEDULE']} rows={visible.map(x=>[days[x.weekday],x.starts_at.slice(0,5)+'–'+x.ends_at.slice(0,5),[x.class?.session?.name,x.class?.branch?.code,x.class?.code,x.class?.name].filter(Boolean).join(' · '),[x.class_subject?.subject?.name,x.class_subject?.semester?`Semester ${x.class_subject.semester}`:null].filter(Boolean).join(' · ')||'—',x.teacher?.full_name||x.teacher?.email||'—',x.room||'—',x.conflict?<Tag tone="amber">Check overlap</Tag>:<Tag tone="green">Clear</Tag>])}/></section></>;
}

function DataTable({headers,rows}){return <div className="table-scroll"><table className="data-table"><thead><tr>{headers.map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((row,i)=><tr key={i}>{row.map((cell,j)=><td key={j}>{cell}</td>)}</tr>)}</tbody></table></div>}
async function registerByRole(role,email,password,metadata){
  if(role==='admin') return supabase.auth.signUp({email,password,options:{emailRedirectTo:window.location.origin,data:metadata}});
  const {data,error}=await supabase.functions.invoke('campus-register',{body:{...metadata,role,email,password}});
  if(error){
    let message=error.message||'Campus registration failed.';
    const response=error.context;
    if(response&&typeof response.clone==='function'){
      try{const payload=await response.clone().json();if(typeof payload?.error==='string')message=payload.error;else if(response.status)message+=` (HTTP ${response.status})`}
      catch{if(response.status)message+=` (HTTP ${response.status})`}
    }
    return {data:null,error:new Error(message)};
  }
  if(data?.error) return {data:null,error:new Error(data.error)};
  return {data:{session:null,user:{id:data.user_id}},error:null,message:data.message};
}

function AuthDialog({mode,setMode,role,setRole,user,close,notify,setUser,setProfile,standalone=false}){
  const [busy,setBusy]=useState(false),[resendBusy,setResendBusy]=useState(false),[resendEmail,setResendEmail]=useState(''),[error,setError]=useState('');
  const [campusBranches,setCampusBranches]=useState([]),[campusSessions,setCampusSessions]=useState([]),[campusPairs,setCampusPairs]=useState([]);
  const [pickedBranch,setPickedBranch]=useState(''),[pickedSession,setPickedSession]=useState(''),[campusName,setCampusName]=useState(''),[campusChecked,setCampusChecked]=useState(false);
  const clearCampus=()=>{setCampusChecked(false);setCampusName('');setCampusBranches([]);setCampusSessions([]);setCampusPairs([]);setPickedBranch('');setPickedSession('')};
  const findCampus=async e=>{
    const code=e.currentTarget.value.trim().toUpperCase();
    clearCampus();
    if(!code||!isSupabaseConfigured)return;
    try{
      const {data:campus,error:campusError}=await supabase.from('campuses').select('id,campus_code,name').eq('campus_code',code).eq('is_active',true).maybeSingle();
      if(campusError)throw campusError;
      if(!campus)throw new Error('Campus ID not found. Check with your campus admin.');
      const [branches,sessions,pairs]=await Promise.all([
        supabase.from('branches').select('id,name,code').eq('campus_id',campus.id).eq('is_active',true).order('name'),
        supabase.from('academic_sessions').select('id,name').eq('campus_id',campus.id).eq('is_active',true).order('name'),
        supabase.from('session_branches').select('branch_id,session_id').eq('campus_id',campus.id)
      ]);
      if(branches.error||sessions.error||pairs.error)throw branches.error||sessions.error||pairs.error;
      setCampusName(campus.name);setCampusBranches(branches.data||[]);setCampusSessions(sessions.data||[]);setCampusPairs(pairs.data||[]);
      setPickedSession(sessions.data?.[0]?.id||'');setCampusChecked(true);setError('');
    }catch(err){setError(err.message||'Could not load campus details.')}
  };
  const studentBranches=campusBranches.filter(b=>campusPairs.some(p=>p.branch_id===b.id&&p.session_id===pickedSession));
  const studentSessions=campusSessions.filter(x=>campusPairs.some(p=>p.session_id===x.id&&(!pickedBranch||p.branch_id===pickedBranch)));
  const resendConfirmation=async()=>{
    if(!resendEmail)return;setResendBusy(true);
    const {error}=await supabase.auth.resend({type:'signup',email:resendEmail,options:{emailRedirectTo:window.location.origin}});
    setError(error?error.message:'A fresh confirmation email was sent. Use the newest email link.');setResendBusy(false);
  };
  const submit=async e=>{
    e.preventDefault();setError('');setBusy(true);
    const form=new FormData(e.currentTarget),email=form.get('email'),password=form.get('password'),full_name=form.get('name');
    setResendEmail(email?.toString()||'');
    if(!isSupabaseConfigured){setBusy(false);close();notify('Fill in the Supabase values in the project .env file, then restart the app to activate sign in.');return}
    try{
      if(mode==='register'){
        const campusCode=form.get('campus_code')?.toString().trim().toUpperCase();
        if(role==='admin'){
          if(!form.get('campus_name')?.toString().trim())throw new Error('Enter the name of the campus you are creating.');
        }else{
          if(!campusCode)throw new Error('Enter the Campus ID provided by your campus.');
          if(!campusChecked)throw new Error('Check the Campus ID before continuing.');
          if(role==='student'&&(!form.get('branch_id')||!form.get('session_id')||!String(form.get('college_registration_number')||'').trim()||!String(form.get('college_roll_number')||'').trim()))throw new Error('Enter your college registration number and roll number, then choose an academic session and branch.');
          if(role==='teacher'&&(!String(form.get('course')||'').trim()||!String(form.get('job_title')||'').trim()))throw new Error('Enter your department and job role or designation.');
        }
        const {data,error}=await registerByRole(role,email,password,{
          full_name,requested_role:role,mobile:form.get('phone')||null,gender:form.get('gender')||null,
          campus_code:campusCode,campus_name:form.get('campus_name')||null,campus_address:form.get('campus_address')||null,
          branch_id:form.get('branch_id')||null,session_id:form.get('session_id')||null,
          college_registration_number:form.get('college_registration_number')||null,college_roll_number:form.get('college_roll_number')||null,
          department:form.get('course')||null,job_title:form.get('job_title')||null,address:form.get('address')||null,
          guardian_name:form.get('guardian_name')||null,guardian_mobile:form.get('guardian_mobile')||null,
          emergency_contact_name:form.get('emergency_contact_name')||null,emergency_contact_mobile:form.get('emergency_contact_mobile')||null
        });
        if(error)throw error;
        if(data.session){notify(role==='admin'?'Campus created. Check your email, then sign in and add branches.':'Registration sent. Your campus admin must approve your account.');close()}
        else{
          setMode('login');
          setError(role==='admin'?'Campus created. Confirm your email once, then sign in.':role==='teacher'?'Account created. Sign in after the campus admin approves your teacher profile.':'Account created. Sign in; your campus enrollment will need approval before you can access class study data.');
        }
      }else{
        const {data,error}=await supabase.auth.signInWithPassword({email,password});
        if(error)throw error;
        const {data:profile,error:profileError}=await supabase.from('profiles').select('role,account_status,full_name,email,mobile,gender,address,department,job_title,campus_id').eq('id',data.user.id).single();
        if(profileError||!profile)throw new Error('Campus profile is unavailable. Ask your campus administrator to check your account.');
        if(profile.role!==role){await supabase.auth.signOut();throw new Error(`This account belongs to the ${roles[profile.role]||'campus'} login. Choose the matching role and try again.`)}
        if(profile.account_status==='suspended'){await supabase.auth.signOut();throw new Error('This campus account is paused. Contact your campus administrator.')}
        let details={};try{details=await loadRoleProfileDetails(data.user,profile)}catch(detailError){console.warn('Optional profile details could not be loaded:',detailError)}
        setProfile({...profile,...details,college_registration_number:details.enrollment?.college_registration_number||data.user.user_metadata?.college_registration_number||null});
        setRole(profile.role);localStorage.setItem('mc-role',profile.role);setUser(data.user);
        notify(profile.account_status==='pending'?'Signed in. Your campus account is waiting for admin verification.':'Welcome back.');close();
      }
    }catch(err){setError(err.message||'Could not complete that request.')}finally{setBusy(false)}
  };
  return <div className="modal-layer" onMouseDown={e=>{if(e.target===e.currentTarget&&mode==='login')close()}}>
    <section className="auth-modal" role="dialog" aria-modal="true" aria-labelledby="auth-title">
      {!standalone&&<button className="modal-x" onClick={close} aria-label="Close"><X size={19}/></button>}
      <div className="modal-brand"><span className="brand-symbol"><GraduationCap size={20}/></span><b>mastercampus</b></div>
      <h2 id="auth-title">{user?'Your campus account':mode==='register'?'A fresh start, together.':'Welcome back.'}</h2>
      <p>{user?'Your account is connected to Master Campus.':mode==='register'?'Create your account and find your place on campus.':'Sign in to pick up where you left off.'}</p>
      {user?<button className="btn btn-primary btn-wide" onClick={close}>Done</button>:<>
        <div className="auth-tabs">
          <button className={mode==='login'?'active':''} onClick={()=>{setError('');setMode('login')}}>Sign in</button>
          <button className={mode==='register'?'active':''} onClick={()=>{setError('');if(role==='admin'||role==='platform_admin')setRole('student');setMode('register')}}>Create account</button>
        </div>
        <form onSubmit={submit}>
          <div className="role-picker-label">{mode==='login'?'Choose your login':'Create an account as'}</div>
          <div className="auth-role-grid">{(mode==='login'?Object.entries(roles):Object.entries(roles).filter(([key])=>key!=='platform_admin')).map(([key])=><button type="button" key={key} className={`auth-role-option ${role===key?'active':''}`} aria-pressed={role===key} onClick={()=>setRole(key)}>{key==='student'?'Student':key==='teacher'?'Teacher':key==='admin'?'Campus Admin':'Platform Admin'}</button>)}</div>
          {mode==='register'&&<>
            <label>Full name<input name="name" autoComplete="name" required placeholder="Your full name"/></label>
            <div className="form-row"><label>Mobile number<input name="phone" inputMode="tel" maxLength="40" required placeholder="+91"/></label><label>Gender<select name="gender"><option value="">Choose…</option><option>Woman</option><option>Man</option><option>Non-binary</option><option>Prefer not to say</option></select></label></div>
            {role==='admin'?<>
              <label>Campus name<input name="campus_name" required maxLength={120} placeholder="e.g. Master Campus Institute"/></label>
              <label>Campus address<input name="campus_address" placeholder="City, state"/></label>
              <p className="form-note"><Building2 size={14}/> Set the official campus name first. Students and teachers will see this name when they enter the Campus ID. You can update the name and address later from the campus overview.</p>
            </>:<>
              <label>Campus ID<input name="campus_code" required placeholder="e.g. MC-7FA93C21" onChange={()=>{clearCampus();setError('')}} onBlur={findCampus}/></label>
              {campusChecked&&<>
                <p className="form-note"><Building2 size={14}/> <b>{campusName}</b> · {campusSessions.length} active session{campusSessions.length===1?'':'s'} · {studentBranches.length} branch{studentBranches.length===1?'':'es'} in selected session</p>
                {role==='student'?<>
                  <div className="form-row"><label>Academic session<select name="session_id" required value={pickedSession} onChange={e=>{setPickedSession(e.target.value);setPickedBranch('')}}><option value="">Select session</option>{studentSessions.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label><label>Branch<select name="branch_id" required value={pickedBranch} onChange={e=>setPickedBranch(e.target.value)}><option value="">Select branch</option>{studentBranches.map(b=><option key={b.id} value={b.id}>{b.code} · {b.name}</option>)}</select></label></div>
                  <label>College registration number<input name="college_registration_number" required maxLength="80" autoComplete="off" placeholder="Number issued by your college"/></label>
                  <label>College roll number<input name="college_roll_number" required maxLength="80" autoComplete="off" placeholder="Your roll number in this branch and session"/></label>
                  <label>Residential address<input name="address" autoComplete="street-address" maxLength="240" required placeholder="House, street, city"/></label>
                  <p className="form-note"><ShieldCheck size={14}/> Your college registration number is unique in the campus. Roll number must be unique within the selected branch and session.</p>
                  <details className="optional-details"><summary>Optional: parent and emergency contacts</summary><div className="form-row"><label>Parent / guardian name<input name="guardian_name" autoComplete="name"/></label><label>Parent / guardian phone<input name="guardian_mobile" inputMode="tel"/></label></div><div className="form-row"><label>Emergency contact name<input name="emergency_contact_name"/></label><label>Emergency contact phone<input name="emergency_contact_mobile" inputMode="tel"/></label></div></details>
                </>:<>
                  <div className="form-row"><label>Department<input name="course" required maxLength="120" placeholder="e.g. Computer Science"/></label><label>Job role / designation<input name="job_title" required maxLength="120" placeholder="e.g. Assistant Professor"/></label></div>
                  <p className="form-note"><ShieldCheck size={14}/> A campus admin will verify your teacher account.</p>
                  <label>Address<input name="address" autoComplete="street-address" placeholder="Residential address"/></label>
                </>}
              </>}
            </>}
          </>}
          <label>Email address<input name="email" type="email" autoComplete="email" required placeholder="you@campus.edu" onChange={e=>setResendEmail(e.target.value)}/></label>
          <label>Password<input name="password" type="password" autoComplete={mode==='register'?'new-password':'current-password'} minLength="8" required placeholder="At least 8 characters"/></label>
          {error&&<p className="form-error">{error}</p>}
          {mode==='login'&&error.toLowerCase().includes('email not confirmed')&&<button type="button" className="text-action" disabled={resendBusy||!resendEmail} onClick={resendConfirmation}>{resendBusy?'Sending…':'Resend confirmation email'}</button>}
          <button className="btn btn-primary btn-wide" disabled={busy}>{busy?'One moment…':mode==='register'?'Create my account':'Sign in'} <ArrowRight size={15}/></button>
        </form>
        <div className="auth-secure"><LockKeyhole size={12}/> Your account is protected by campus sign-in</div>
      </>}
    </section>
  </div>
}

function QuizDialog({ready,setReady,close,notify,user}){
  const [options,setOptions]=useState([]),[sourceKey,setSourceKey]=useState(''),[count,setCount]=useState(5),[difficulty,setDifficulty]=useState('mixed');
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[quiz,setQuiz]=useState(null),[answers,setAnswers]=useState({}),[score,setScore]=useState(null);
  useEffect(()=>{let mounted=true;(async()=>{if(!isSupabaseConfigured||!user)return;try{const classes=await loadMyClasses(user,'student'),ids=classes.map(c=>c.id);if(!ids.length){if(mounted)setOptions([]);return}const [m,a,u]=await Promise.all([supabase.from('materials').select('id,class_id,title,description,content_text').in('class_id',ids).order('created_at',{ascending:false}),supabase.from('assignments').select('id,class_id,title,description').in('class_id',ids).order('due_at',{ascending:true}),supabase.from('syllabus_units').select('id,class_id,title,description').in('class_id',ids).order('sort_order')]);for(const r of [m,a,u])if(r.error)throw r.error;const choices=[...(m.data||[]).map(x=>({...x,kind:'material'})),...(a.data||[]).map(x=>({...x,kind:'assignment'})),...(u.data||[]).map(x=>({...x,kind:'syllabus'}))].filter(x=>(x.content_text||x.description||'').length>30);if(mounted){setOptions(choices);setSourceKey(choices[0]?`${choices[0].kind}:${choices[0].id}`:'')}}catch(err){if(mounted)setError(err.message)}})();return()=>{mounted=false}},[user]);
  const generate=async()=>{setError('');setBusy(true);try{if(!isSupabaseConfigured||!user)throw new Error('Sign in to your campus account and connect Supabase before generating a course quiz.');const source=options.find(x=>`${x.kind}:${x.id}`===sourceKey);if(!source)throw new Error('No class source with lesson notes is available yet. Ask your teacher to add source notes to the material, assignment, or syllabus.');const {data:payload,error}=await supabase.functions.invoke('campus-ai',{body:{action:'quiz',sourceKind:source.kind,sourceId:source.id,count:Number(count),difficulty}});if(error)throw error;if(payload?.error)throw new Error(payload.error);setQuiz(payload);setAnswers({});setScore(null);setReady(true)}catch(err){setError(err.message)}finally{setBusy(false)}};
  const finish=async()=>{if(!quiz)return;const total=quiz.questions.length,correct=quiz.questions.reduce((n,q,i)=>n+(Number(answers[i])===q.answer_index?1:0),0);setScore({correct,total});if(isSupabaseConfigured){const {error:saveError}=await supabase.from('generated_quizzes').update({score:correct,completed_at:new Date().toISOString()}).eq('id',quiz.id);if(saveError)setError(`Score could not be saved: ${saveError.message}`)}};
  return <div className="modal-layer" onMouseDown={e=>{if(e.target===e.currentTarget)close()}}><section className="auth-modal quiz-modal" role="dialog" aria-modal="true" aria-labelledby="quiz-title"><button className="modal-x" onClick={close} aria-label="Close"><X size={19}/></button><div className="quiz-modal-icon"><Sparkles size={21}/></div><span className="eyebrow">A LITTLE PRACTICE GOES A LONG WAY</span><h2 id="quiz-title">{score?'Nice work.':quiz?'Your practice quiz.':'Build your study quiz.'}</h2><p>{score?`You got ${score.correct} out of ${score.total} questions right.`:quiz?'Choose your answer for each question. Your result will be saved to your learning history.':'Choose a course source. The quiz is generated from your teacher’s saved notes.'}</p>{!quiz&&<><label>Course material<select value={sourceKey} onChange={e=>setSourceKey(e.target.value)} disabled={!options.length}><option value="">{options.length?'Choose a study source':'No class notes available yet'}</option>{options.map(x=><option key={`${x.kind}:${x.id}`} value={`${x.kind}:${x.id}`}>{x.title} · {x.kind}</option>)}</select></label><div className="form-row"><label>Question count<select value={count} onChange={e=>setCount(e.target.value)}><option value="5">5 questions</option><option value="10">10 questions</option><option value="15">15 questions</option></select></label><label>Difficulty<select value={difficulty} onChange={e=>setDifficulty(e.target.value)}><option value="mixed">Mixed review</option><option value="warmup">Quick warm-up</option><option value="challenge">Challenge me</option></select></label></div></>}{quiz&&!score&&<div className="quiz-question-list">{quiz.questions.map((q,i)=><article className="quiz-question" key={i}><b>{i+1}. {q.question}</b>{q.options.map((option,j)=><label className={`quiz-option ${answers[i]===j?'quiz-option-selected':''}`} key={j}><input type="radio" name={`q${i}`} checked={answers[i]===j} onChange={()=>setAnswers({...answers,[i]:j})}/>{option}</label>)}</article>)}</div>}{score&&<div className="quiz-review">{quiz.questions.map((q,i)=><div key={i}><b>{i+1}. {answers[i]===q.answer_index?'Correct':'Review'} · {q.options[q.answer_index]}</b><span>{q.explanation}</span></div>)}</div>}{error&&<p className="form-error">{error}</p>}{!quiz?<button className="btn btn-primary btn-wide" disabled={busy||!sourceKey} onClick={generate}>{busy?'Building your quiz…':'Generate my quiz'} <Sparkles size={15}/></button>:!score?<button className="btn btn-primary btn-wide" disabled={Object.keys(answers).length<quiz.questions.length} onClick={finish}>Check my answers <Check size={15}/></button>:<button className="btn btn-primary btn-wide" onClick={close}>Done <Check size={15}/></button>}<div className="auth-secure"><LockKeyhole size={12}/> Quiz questions are generated from your selected class notes</div></section></div>
}

class AppRecoveryBoundary extends React.Component{
  state={failed:false};
  static getDerivedStateFromError(){return {failed:true}}
  componentDidCatch(error){console.error('Master Campus UI crashed:',error)}
  clearOfflineCache=async()=>{try{const registrations=await navigator.serviceWorker?.getRegistrations();await Promise.all((registrations||[]).map(registration=>registration.unregister()));if(globalThis.caches){const keys=await globalThis.caches.keys();await Promise.all(keys.filter(key=>key.startsWith('master-campus-shell-')).map(key=>globalThis.caches.delete(key)))}}finally{window.location.reload()}}
  render(){if(!this.state.failed)return this.props.children;return <main className="auth-screen"><section className="pending-card"><span className="eyebrow">CAMPUS RECOVERY</span><h1>This page hit a problem</h1><p>Your saved campus data is stored in Supabase. Reload the app, or clear its offline cache if this keeps happening.</p><div className="class-actions"><button className="btn btn-primary" onClick={()=>window.location.reload()}>Reload app</button><button className="btn btn-secondary" onClick={this.clearOfflineCache}>Clear offline cache and reload</button></div></section></main>}
}
createRoot(document.getElementById('root')).render(<AppRecoveryBoundary><React.StrictMode><App/></React.StrictMode></AppRecoveryBoundary>);
if('serviceWorker' in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('/service-worker.js').catch(error=>console.warn('Campus offline shell was not registered:',error)));
