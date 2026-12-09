import './app.css';
import { Select } from './ui/select';
import './theme.css';
import './glass.css';
import './motion.css';
import './ui/ui.css';
import './phone.css';
import './readable.css';
import './nav-motion.css';
import './layout.css';
import { HomeGuide } from './home-guide';
import { SchoolSetupPath, type PathTarget } from './school-path';
import { useDismiss } from './ui/dismiss';
import { useClosable } from './motion';
import { Suspense, lazy, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useLocaleDom } from './localization';
import { Link, Redirect, useLocation } from 'wouter';
import { authCopy, AuthLoadingPage, AuthStatusPage, getRoleLabel, LoginPage, ProfilePage } from './auth-pages';
import { PublicLanding } from './public-home';
import { useAuth } from './auth-context';
import { DirectorDashboard, ParentCabinet } from './cabinets';
import { LessonPlanner, SchoolImport, UserAvatar, useMustChangePassword } from './school-tools';
import { LoadingBlock } from './ui/loading';
import { UpdateBanner } from './update-check';
import { LessonNowBar } from './lesson-now-bar';
import { StudentPulse } from './student-home';
import { RepeatToday } from './lesson-roles';
import { TodayLessons } from './today';
import { HomeStats } from './home-stats';
import { NAV_ICON, IconJournal, IconPlan, IconHomework, IconClasses, IconTopic } from './nav-icons';
import { GlassTabs, LensGroup, ThemeSwitch, useSwipeTabs, useTheme } from './glass-nav';
import { NotificationsBell, StatsSection } from './account';
import { customFetch, type User } from '@workspace/api-client-react';
import { useSchoolData, type SchoolData } from './school-data';
import { useSchoolCourse } from './school-course';
import {
  Activity, ArrowLeft, ArrowRight, BookOpen, Bookmark, Check, CheckCircle2, ChevronDown,
  ChevronLeft, ChevronRight, CircleHelp, ClipboardCheck, Clock3, Download, Eraser, FileText,
  GraduationCap, Highlighter, Home, Info, Library, Menu,
  Minus, Monitor, MoreHorizontal, Pen, Plus, Presentation, RotateCcw, Save, Search, Send,
  Settings, Shapes, ShieldCheck, Sparkles, Timer, Trash2, Undo2, Upload, Users, Video,
  Wifi, X, ZoomIn, ZoomOut,
  Atom, BarChart3, BookMarked, CalendarClock, FlaskConical, ListChecks, MessageCircle, CalendarCheck2, LayoutDashboard, MonitorPlay, NotebookPen, PenTool, School, UserRound,
} from 'lucide-react';
// Pages that are not on the first screen load only when opened: the first page comes up faster.
// Pages and panels that are not needed to draw the sign-in or home screen: each loads when it is opened,
// and for a signed-in person they are fetched quietly after the first screen (see preloadPages).
const pageLoaders = {
  attendance: () => import('./attendance-page'),
  calendar: () => import('./school-calendar'),
  owner: () => import('./owner-setup'),
  requests: () => import('./school-requests'),
  schedule: () => import('./schedule'),
  extras: () => import('./extras'),
  panels: () => import('./school-panels'),
};
let pagesPreloaded = false;
function preloadPages() {
  if (pagesPreloaded) return;
  pagesPreloaded = true;
  const run = () => { for (const load of Object.values(pageLoaders)) void load().catch(() => {}); };
  const idle = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
  if (idle) idle(run, { timeout: 2500 }); else window.setTimeout(run, 1200);
}
const AttendancePage = lazy(() => pageLoaders.attendance().then((m) => ({ default: m.AttendancePage })));
const SchoolCalendarPanel = lazy(() => pageLoaders.calendar().then((m) => ({ default: m.SchoolCalendarPanel })));
const OwnerOverview = lazy(() => pageLoaders.owner().then((m) => ({ default: m.OwnerOverview })));
const TestModeToggle = lazy(() => pageLoaders.owner().then((m) => ({ default: m.TestModeToggle })));
const SchoolAccessPanel = lazy(() => pageLoaders.owner().then((m) => ({ default: m.SchoolAccessPanel })));
const AuditPanel = lazy(() => pageLoaders.requests().then((m) => ({ default: m.AuditPanel })));
const EnrollRequestPanel = lazy(() => pageLoaders.requests().then((m) => ({ default: m.EnrollRequestPanel })));
const MyRequestsPanel = lazy(() => pageLoaders.requests().then((m) => ({ default: m.MyRequestsPanel })));
const OwnerRequestsPanel = lazy(() => pageLoaders.requests().then((m) => ({ default: m.OwnerRequestsPanel })));
const SchoolPeoplePanel = lazy(() => pageLoaders.requests().then((m) => ({ default: m.SchoolPeoplePanel })));
const SchedulePage = lazy(() => pageLoaders.schedule().then((m) => ({ default: m.SchedulePage })));
const AnnouncementsPanel = lazy(() => pageLoaders.extras().then((m) => ({ default: m.AnnouncementsPanel })));
const AttendanceSummary = lazy(() => pageLoaders.extras().then((m) => ({ default: m.AttendanceSummary })));
const GradeJournal = lazy(() => pageLoaders.extras().then((m) => ({ default: m.GradeJournal })));
const SchoolScopeSummary = lazy(() => pageLoaders.panels().then((m) => ({ default: m.SchoolScopeSummary })));
const ServerAdminSchoolsPanel = lazy(() => pageLoaders.panels().then((m) => ({ default: m.ServerAdminSchoolsPanel })));
const ServerClassesPanel = lazy(() => pageLoaders.panels().then((m) => ({ default: m.ServerClassesPanel })));
const ServerSchoolOverview = lazy(() => pageLoaders.panels().then((m) => ({ default: m.ServerSchoolOverview })));
const ServerTeachingPanel = lazy(() => pageLoaders.panels().then((m) => ({ default: m.ServerTeachingPanel })));
const ServerAccountsPanel = lazy(() => pageLoaders.panels().then((m) => ({ default: m.ServerAccountsPanel })));
const ServerTopicAssignPanel = lazy(() => pageLoaders.panels().then((m) => ({ default: m.ServerTopicAssignPanel })));
const GradesPage = lazy(() => import('./grades').then((m) => ({ default: m.GradesPage })));
const ClassJournal = lazy(() => import('./journal').then((m) => ({ default: m.ClassJournal })));
const CheckHomeworkPage = lazy(() => import('./check-homework').then((m) => ({ default: m.CheckHomeworkPage })));
const MessagesPage = lazy(() => import('./ecosystem').then((m) => ({ default: m.MessagesPage })));
const ParentWeekPanel = lazy(() => import('./ecosystem').then((m) => ({ default: m.ParentWeekPanel })));
const SchoolAnalyticsPage = lazy(() => import('./ecosystem').then((m) => ({ default: m.SchoolAnalyticsPage })));
const TeacherDayPage = lazy(() => import('./ecosystem').then((m) => ({ default: m.TeacherDayPage })));
const TimetableChangesPage = lazy(() => import('./ecosystem').then((m) => ({ default: m.TimetableChangesPage })));
const PdfViewer = lazy(() => import("./pdf-viewer").then((m) => ({ default: m.PdfViewer })));
// Big pages load only when opened, so the first screen (sign-in, overview) appears faster.
const LessonRoomPage = lazy(() => import('./lesson-room').then((m) => ({ default: m.LessonRoomPage })));
const ChemLabPage = lazy(() => import('./chem-lab').then((m) => ({ default: m.ChemLabPage })));
const TrainerPage = lazy(() => import('./trainer').then((m) => ({ default: m.TrainerPage })));
const HomeroomPanel = lazy(() => import('./homeroom').then((m) => ({ default: m.HomeroomPanel })));
const SchoolBooks = lazy(() => import('./school-books').then((m) => ({ default: m.SchoolBooks })));
const ClassSetup = lazy(() => import('./class-setup').then((m) => ({ default: m.ClassSetup })));
const OwnerSchoolWizard = lazy(() => pageLoaders.owner().then((m) => ({ default: m.OwnerSchoolWizard })));
const LabPage = lazy(() => import('./today-pages').then((m) => ({ default: m.LabPage })));
const LessonDayPage = lazy(() => import('./today-pages').then((m) => ({ default: m.LessonDayPage })));
const LessonPreviewPage = lazy(() => import('./today-pages').then((m) => ({ default: m.LessonPreviewPage })));
const TodayCoursePage = lazy(() => import('./today-pages').then((m) => ({ default: m.TodayCoursePage })));

type Lang = 'Uzbek' | 'Русский' | 'English';
type Book = { id:string; title:string; subject:string; language:string; author:string; year:string; chapters:string[]; tone:string; pdf?:string; pdfUrl?:string };
type QuizDraft = { id:number; title:string; type:string; prompt:string; choices?:string[]; correct?:string; explanation?:string; source?:'teacher'|'ai-preview'; published?:boolean };
const NAV_LABELS:Record<Lang,Record<string,string>>={
  Uzbek:{Support:'Yordam va chat','My grades':'Mening baholarim',Trainer:'Trenajyor',Schedule:'Jadval','Check homework':'Uy vazifalari',Classes:'Sinflar',Overview:'Umumiy ko‘rinish','Textbook library':'Darsliklar kutubxonasi',Practice:'Mashq', 'Lesson room':'Onlayn dars','Interactive board':'Interaktiv doska','Homework scan':'Uy vazifasi','Teacher workspace':'O‘qituvchi kabineti','Family view':'Oila kabineti','School insights':'Maktab',Administration:'Boshqaruv','Topics & 3D':'Dars mavzusi','Attendance':'Davomat',Homework:'Uy vazifalari','Chemistry lab':'3D studiya','My day':'Mening kunim',Messages:'Xabarlar',Analytics:'Tahlil',Finance:'To‘lovlar',Changes:'O‘zgarishlar'},
  Русский:{Support:'Поддержка и чат','My grades':'Мои оценки',Trainer:'Тренажёр дня',Schedule:'Расписание','Check homework':'Домашние задания',Classes:'Классы',Overview:'Обзор','Textbook library':'Библиотека учебников',Practice:'Практика','Lesson room':'Онлайн-урок','Interactive board':'Интерактивная доска','Homework scan':'Домашние задания','Teacher workspace':'Кабинет учителя','Family view':'Кабинет семьи','School insights':'Школа',Administration:'Управление','Topics & 3D':'Тема урока','Attendance':'Давомат',Homework:'Домашние задания','Chemistry lab':'3D-студия','My day':'Мой день',Messages:'Сообщения',Analytics:'Аналитика',Finance:'Оплаты',Changes:'Замены'},
  English:{Support:'Support & chat','My grades':'My grades',Trainer:'Trainer',Schedule:'Timetable','Check homework':'Homework',Overview:'Overview',Classes:'Classes','Topics & 3D':'Lesson topic','Lesson room':'Online lesson','Attendance':'Attendance',Homework:'Homework','Chemistry lab':'3D studio','Textbook library':'Textbooks','Interactive board':'Interactive board','Teacher workspace':'Teacher workspace','Family view':'Family','School insights':'School',Administration:'Administration','My day':'My day',Messages:'Messages',Analytics:'Analytics',Finance:'Payments',Changes:'Changes'}
};
const BOOKS:Book[]=[
  {id:'matematika-7-daftar',title:'Математика 7 класс — тетрадь',subject:'Mathematics',language:'Russian',author:'Идаум',year:'2026',chapters:['Полный тетрадь ученика'],tone:'',pdf:'/books/matematika-7-daftar.pdf'},
  {id:'fizika-7-daftar',title:'Физика 7 класс — тетрадь',subject:'Physics',language:'Russian',author:'Идаум',year:'2026',chapters:['Полный тетрадь ученика'],tone:'ink',pdf:'/books/fizika-7-daftar.pdf'},
  {id:'biologiya-7-daftar',title:'Биология 7 класс — тетрадь',subject:'Biology',language:'Russian',author:'Идаум',year:'2026',chapters:['Полный тетрадь ученика'],tone:'sage',pdf:'/books/biologiya-7-daftar.pdf'},
  {id:'kimyo-7-daftar',title:'Химия 7 класс — тетрадь',subject:'Chemistry',language:'Russian',author:'Идаум',year:'2026',chapters:['Полный тетрадь ученика'],tone:'alt',pdf:'/books/kimyo-7-daftar.pdf'},
  {id:'matematika-7-darslik',title:'Математика 7 класс — учебник',subject:'Mathematics',language:'Russian',author:'Идаум',year:'2026',chapters:['Учебник'],tone:'',pdf:'/books/matematika-7-darslik.pdf'},
  {id:'fizika-7-darslik',title:'Физика 7 класс — учебник',subject:'Physics',language:'Russian',author:'Идаум',year:'2026',chapters:['Учебник'],tone:'ink',pdf:'/books/fizika-7-darslik.pdf'},
  {id:'biologiya-7-darslik',title:'Биология 7 класс — учебник',subject:'Biology',language:'Russian',author:'Идаум',year:'2026',chapters:['Учебник'],tone:'sage',pdf:'/books/biologiya-7-darslik.pdf'},
  {id:'kimyo-7-darslik',title:'Химия 7 класс — учебник',subject:'Chemistry',language:'Russian',author:'Идаум',year:'2026',chapters:['Учебник'],tone:'alt',pdf:'/books/kimyo-7-darslik.pdf'},
];
function readLocal<T>(key:string,fallback:T):T{try{const v=localStorage.getItem('eduverse:'+key);return v?JSON.parse(v) as T:fallback}catch{return fallback}}
function useSavedState<T>(key:string,initial:T){const [value,setValue]=useState<T>(()=>readLocal(key,initial));useEffect(()=>{localStorage.setItem('eduverse:'+key,JSON.stringify(value))},[key,value]);return [value,setValue] as const}
function App(){
  const [location,setLocation]=useLocation();
  const [lang,setLang]=useSavedState<Lang>('language','Uzbek');
  const auth=useAuth();
  const hasLocalSession=auth.status==='authenticated'||auth.status==='offline';
  useLocaleDom(lang,location);
  useEffect(()=>{localStorage.removeItem('eduverse:role')},[]);
  useEffect(()=>{document.body.dataset.role=auth.user?.role??''},[auth.user?.role]);
  useEffect(()=>{if(auth.user)preloadPages()},[auth.user]);
  const [progress,setProgress]=useSavedState<Record<string,number>>('reading-progress',{});
  const [saved,setSaved]=useSavedState<string[]>('bookmarks',[]);
  const [notes,setNotes]=useSavedState<Record<string,string>>('notes',{});
  const [mobileOpen,setMobileOpen]=useState(false);
  const [theme,setTheme]=useTheme();
  const school=useSchoolData(auth.user,auth.status);
  // The school's own textbooks with topics prepared from the PDF: loaded once, used by lessons, 3D and tests.
  useSchoolCourse(auth.user?school.memberships[0]?.schoolId:undefined);
  // Hooks stay above every early return (sign-in pages, loading states).
  const mustChangePassword=useMustChangePassword(auth.user?.id??null);
  useEffect(()=>{
    const hasQrCode = typeof window!=='undefined' && new URLSearchParams(window.location.search).has('qr');
    if(hasLocalSession&&auth.user&&!hasQrCode&&(location==='/login'||location==='/register'))setLocation('/dashboard');
  },[hasLocalSession,auth.user,location,setLocation]);
  useEffect(()=>{setMobileOpen(false);window.scrollTo?.({top:0})},[location]);
  const sidebarRef=useRef<HTMLElement>(null);const menuBtnRef=useRef<HTMLButtonElement>(null);
  useDismiss(mobileOpen,()=>setMobileOpen(false),[sidebarRef,menuBtnRef]);
  const userRole=auth.user?.role;
  // A pupil sees the online lesson only while a teacher has it open for their class.
  const openRoom=useOpenRoom(userRole==='student'&&auth.status==='authenticated');
  const visible=userRole?ROLE_NAV[userRole].filter(label=>label!=='Lesson room'||(userRole==='student'&&openRoom)).map(label=>NAV_ITEMS.find(item=>item.label===label)).filter((item):item is NavItem=>Boolean(item)):[];
  const active=(href:string)=>href==='/dashboard'?(location==='/'||location==='/dashboard'):location===href||location.startsWith(href+'/');
  // Phone bottom bar: a page opened from a tab to the right slides in from the right (and back from the left).
  const bottomIndex=(path:string)=>userRole?MOBILE_NAV[userRole].findIndex(label=>{const item=NAV_ITEMS.find(entry=>entry.label===label);return Boolean(item&&(item.href==='/dashboard'?(path==='/'||path==='/dashboard'):path===item.href||path.startsWith(item.href+'/')))}):-1;
  const navTrack=useRef({path:location,dir:''});
  if(navTrack.current.path!==location){const from=bottomIndex(navTrack.current.path),to=bottomIndex(location);navTrack.current={path:location,dir:from>=0&&to>=0&&from!==to?(to>from?'nav-forward':'nav-back'):''};}
  const [langChanging,setLangChanging]=useState(false);
  function changeLang(value:Lang){
    if(value===lang)return;
    setLangChanging(true);
    // The text is swapped in the middle of the fade, so the change feels smooth.
    window.setTimeout(()=>setLang(value),300);
    window.setTimeout(()=>setLangChanging(false),950);
  }
  function navigate(href:string){setLocation(href);setMobileOpen(false)}
  const routeMatch=location.match(/^\/read\/([^/]+)/);const book=routeMatch?BOOKS.find(b=>b.id===routeMatch[1]):undefined;
  const lessonRoomMatch=location.match(/^\/lesson(?:\/([^/]+))?/);const lessonTopicId=lessonRoomMatch?.[1];
  const progressValue=(bookId:string)=>progress[bookId]??1;
  if(location==='/home')return <PublicLanding language={lang} onLanguageChange={setLang} signedIn={hasLocalSession}/>;
  if(location==='/'&&auth.status==='loading')return <AuthLoadingPage language={lang} onLanguageChange={setLang}/>;
  if(location==='/'&&!hasLocalSession)return <LoginPage language={lang} onLanguageChange={setLang} onSuccess={()=>navigate('/dashboard')}/>;
  if(location==='/login'||location==='/register'){
    const hasQrCode = typeof window!=='undefined' && new URLSearchParams(window.location.search).has('qr');
    if(hasLocalSession&&!hasQrCode)return <AuthLoadingPage language={lang} onLanguageChange={setLang}/>;
    return <LoginPage language={lang} onLanguageChange={setLang} onSuccess={()=>navigate('/dashboard')}/>;
  }
  if(auth.status==='loading')return <AuthLoadingPage language={lang} onLanguageChange={setLang}/>;
  if(auth.status==='unavailable')return <AuthStatusPage language={lang} onLanguageChange={setLang} onRetry={()=>void auth.refreshSession()} detail={auth.serviceError}/>;
  if(!hasLocalSession){
    // Signed out (also in another tab): straight to the sign-in form.
    return <LoginPage language={lang} onLanguageChange={setLang} onSuccess={()=>navigate(location==='/'?'/dashboard':location)}/>;
  }
  const protectedRoutes:Record<string,User['role'][]> = {
    '/dashboard':['student','teacher','parent','school_director','school_admin','education_admin','ministry_admin','platform_superadmin'],
    '/classes':['student','teacher','parent','school_director','school_admin','education_admin','ministry_admin','platform_superadmin'],
    '/library':['student','teacher','parent'],
    '/read':['student','teacher','parent'],
    '/topics':['student','teacher'],
    '/course':['student','teacher'],
    '/today':['student','teacher','parent','school_director','school_admin'],
    '/attendance':['teacher','school_director','school_admin'],
    '/teacher':['teacher'],
    '/parent':['parent'],
    '/school':['school_director','school_admin'],
    '/admin':['education_admin','ministry_admin','platform_superadmin'],
    '/board':['teacher'],
    '/lab':['student','teacher'],
    '/grades':['student'],
    '/trainer':['student','teacher'],
    '/lesson':['student','teacher'],
    '/preview':['student','teacher'],
    '/check':['teacher','school_director','school_admin'],
    '/schedule':['student','teacher','parent','school_director','school_admin'],
    '/workspace':['teacher'],
    '/messages':['teacher','parent'],
    '/analytics':['school_director','school_admin'],
    '/finance':['school_director','school_admin'],
    '/changes':['school_director','school_admin'],
    '/support':['student','teacher','parent','school_director','school_admin','education_admin','ministry_admin','platform_superadmin'],
  };
  const protectedRoute=Object.entries(protectedRoutes).find(([path])=>location===path||location.startsWith(path+'/'));
  const forbidden=Boolean(protectedRoute&&auth.user&&!protectedRoute[1].includes(auth.user.role));
  const current=visible.find(item=>active(item.href));
  const pageTitle=location==='/profile'?authCopy(lang).profile:(location.startsWith('/today/')||location==='/preview')?(lang==='Русский'?'Урок':lang==='English'?'Lesson':'Dars'):location==='/trainer'&&!current?(lang==='Русский'?'Тренажёр дня':lang==='English'?'Daily trainer':'Kunlik trenajyor'):book?book.title:current?navLabel(lang,current.label):'EDUVERSE';
  const membership=school.memberships[0];
  const notice=auth.accountNotice;
  return <div className={`app-shell ${mobileOpen ? 'sidebar-open' : ''}`} data-lang-changing={langChanging?'':undefined}>
    <aside ref={sidebarRef} className="sidebar" aria-label="EDUVERSE">
      <button className="sidebar-close" aria-label="Close navigation" onClick={()=>setMobileOpen(false)}><X size={18}/></button>
      <Link href="/dashboard" className="brand" onClick={()=>setMobileOpen(false)}>
        <span className="brand-mark">E</span>
        <span><span className="brand-title">EDUVERSE</span><span className="brand-sub">{membership?.schoolName??'UZ'}</span></span>
      </Link>
      <LensGroup as="nav" vertical className="nav-list" aria-label="Main navigation">
        {visible.map(item=><Link key={item.href} href={item.href} aria-current={active(item.href)?'page':undefined} className={`nav-item tone-${item.tone} ${active(item.href)?'active':''}`} onClick={()=>setMobileOpen(false)}><span className="nav-icon">{(()=>{const Icon=NAV_ICON[item.label];return Icon?<Icon size={18}/>:<item.icon/>})()}</span><span>{navLabel(lang,item.label)}</span></Link>)}
      </LensGroup>
      {auth.user&&<Link href="/profile" className={`side-user ${location==='/profile'?'active':''}`} onClick={()=>setMobileOpen(false)} data-locale-preserve="true">
        <UserAvatar userId={auth.user.id} name={auth.user.username}/>
        <span className="side-user-text"><b>{auth.user.username}</b><small>{getRoleLabel(lang,auth.user.role)}</small></span>
        <Settings size={16}/>
      </Link>}
    </aside>
    <div className="mobile-drawer-backdrop" aria-hidden="true" onClick={()=>setMobileOpen(false)} />
    <main className="main-column">
      <header className="topbar">
        <div className="top-left">
          <button ref={menuBtnRef} className="mobile-menu" aria-label="Open navigation" onClick={()=>setMobileOpen(!mobileOpen)}><Menu size={20}/></button>
          <span className="topbar-title">{pageTitle}</span>
        </div>
        <div className="top-actions">
          {auth.status==='offline'&&<button type="button" className="tag gold" onClick={()=>void auth.refreshSession()}>{lang==='Uzbek'?'Internet yo‘q':lang==='Русский'?'Нет связи':'Offline'}</button>}
          {auth.user&&auth.status==='authenticated'&&<NotificationsBell userId={auth.user.id} language={lang} onOpen={navigate}/>}
          <ThemeSwitch theme={theme} onChange={setTheme} language={lang}/>
          <div className="lang-switch glass-seg" role="group" aria-label="Language">
            <span className="lang-thumb" aria-hidden="true" style={{transform:`translateX(calc(var(--seg-w) * ${(['Uzbek','Русский','English'] as Lang[]).indexOf(lang)}))`}}/>
            {(['Uzbek','Русский','English'] as Lang[]).map(value=><button key={value} type="button" className={lang===value?'active':''} onClick={()=>changeLang(value)}>{value==='Uzbek'?'UZ':value==='Русский'?'RU':'EN'}</button>)}
          </div>
          <button type="button" className="lang-cycle" aria-label="Language" onClick={()=>changeLang(lang==='Uzbek'?'Русский':lang==='Русский'?'English':'Uzbek')}>{lang==='Uzbek'?'UZ':lang==='Русский'?'RU':'EN'}</button>
          {auth.user&&<Link href="/profile" className="top-avatar" aria-label={auth.user.username} title={auth.user.username}><UserAvatar userId={auth.user.id} name={auth.user.username}/></Link>}
        </div>
      </header>
      <UpdateBanner language={lang}/>
      {auth.user&&<LessonNowBar user={auth.user} language={lang} path={location} onOpen={navigate}/>}
      {openRoom&&userRole==='student'&&!location.startsWith('/lesson')&&<button type="button" className="live-lesson-banner" onClick={()=>navigate('/lesson')}><span className="live-dot" aria-hidden="true"/><b>{lang==='Uzbek'?'O‘qituvchi onlayn darsni ochdi':lang==='Русский'?'Учитель открыл онлайн-урок':'Your teacher opened an online lesson'}</b><span>{lang==='Uzbek'?'Kirish':lang==='Русский'?'Войти':'Join'} →</span></button>}
      {notice?.kind==='switched'&&<div className="account-banner" role="alert">
        <Info size={18}/>
        <div>
          <b>{lang==='Uzbek'?`Endi siz ${notice.username} hisobidasiz`:lang==='Русский'?`Теперь вы в аккаунте ${notice.username}`:`You are now signed in as ${notice.username}`}</b>
          <span>{lang==='Uzbek'?'Boshqa oynada boshqa hisobga kirildi. Bitta brauzer — bitta hisob. Ikkinchi hisob uchun Chrome’da yangi profil oching (yuqori o‘ngdagi profil belgisi → «Qo‘shish»).':lang==='Русский'?'В другой вкладке вошли в другой аккаунт. Один браузер — один аккаунт. Для второго аккаунта откройте в Chrome новый профиль (значок профиля справа вверху → «Добавить»).':'Another tab signed in with a different account. One browser, one account. For a second account, open a new Chrome profile (profile icon at the top right → “Add”).'}</span>
        </div>
        <button type="button" className="btn small" onClick={auth.dismissAccountNotice} aria-label="Close"><X size={14}/></button>
      </div>}
      {mustChangePassword&&location!=='/profile'&&<div className="account-banner password-banner" role="status"><ShieldCheck size={18}/><div><b>{lang==='Uzbek'?'Vaqtinchalik parolni almashtiring':lang==='Русский'?'Смените временный пароль':'Change your temporary password'}</b><span>{lang==='Uzbek'?'Bu sizning hisobingiz xavfsizligi uchun.':lang==='Русский'?'Это нужно для безопасности вашего аккаунта.':'This keeps your account safe.'}</span></div><button type="button" className="btn small primary" onClick={()=>navigate('/profile?tab=security')}>{lang==='Uzbek'?'Almashtirish':lang==='Русский'?'Сменить':'Change'}</button></div>}
      <div className={`content ${navTrack.current.dir}`} key={`${location.split('/')[1]}:${auth.user?.id??''}`}>
        <Suspense fallback={<LoadingBlock language={lang}/>}>
        {forbidden&&auth.user?<RoleBlocked language={lang} role={auth.user.role} goHome={()=>navigate('/dashboard')}/>
        :location==='/profile'&&auth.user?<ProfilePage user={auth.user} language={lang} onSignedOut={()=>navigate('/')}/>
        :(location==='/'||location==='/dashboard')&&auth.user&&OWNER_HOME_ROLES.includes(auth.user.role)?<Redirect to="/admin"/>
        :location==='/'||location==='/dashboard'?<RoleOverviewPage user={auth.user!} school={school} language={lang} onOpen={navigate}/>
        :location==='/teacher'&&auth.user?<TeacherPage school={school} user={auth.user} language={lang} onOpen={navigate}/>
        :location==='/parent'&&auth.user?<ParentPage language={lang} onOpen={navigate}/>
        :location==='/school'&&auth.user?<SchoolPage school={school} user={auth.user} language={lang}/>
        :location==='/admin'&&auth.user?<AdminPage role={auth.user.role} language={lang}/>
        :location==='/preview'&&auth.user?<LessonPreviewPage user={auth.user} school={school} language={lang} onOpen={navigate}/>
        :location==='/workspace'&&auth.user?<TeacherDayPage language={lang} onOpen={navigate}/>
        :location==='/messages'&&auth.user?<MessagesPage user={auth.user} language={lang}/>
        :location==='/finance'?<Redirect to="/dashboard"/>
        :(location==='/analytics'||location==='/changes')&&auth.user?<SchoolToolPage school={school} language={lang} page={location.slice(1) as 'analytics'|'changes'}/>
        :location==='/check'&&auth.user?<CheckHomeworkPage school={school} language={lang}/>
        :location==='/schedule'&&auth.user?<SchedulePage user={auth.user} school={school} language={lang} onOpen={navigate}/>
        :location==='/homework/scan'?<Redirect to="/classes"/>
        :location==='/library'?<LibraryPage schoolId={membership?.schoolId} ui={lang} progress={progress} saved={saved} onOpen={id=>{try{localStorage.removeItem(`eduverse:pdf-range:/books/${id}.pdf`)}catch{/* private mode */}navigate('/read/'+id)}}/>
        :book?<ReaderPage language={lang} book={book} page={progressValue(book.id)} setPage={p=>setProgress({...progress,[book.id]:p})} saved={saved} setSaved={setSaved} note={notes[book.id]??''} setNote={v=>setNotes({...notes,[book.id]:v})} />
        :location==='/board'?<Redirect to="/lesson"/>
        :location==='/lab'&&auth.user?<LabPage user={auth.user} language={lang}><ChemLabPage language={lang} user={auth.user}/></LabPage>
        :location==='/trainer'&&auth.user?<TrainerPage user={auth.user} school={school} language={lang}/>
        :location==='/scenes'?<Redirect to="/lab"/>
        :location==='/grades'&&auth.user?<GradesPage school={school} language={lang}/>
        :location.startsWith('/lesson')&&auth.user?<LessonRoomPage user={auth.user} language={lang} prefillTopicId={lessonTopicId}/>
        :location==='/classes'?<ClassesPage school={school} user={auth.user!} language={lang} onOpen={navigate}/>
        :location==='/course'&&auth.user?<TodayCoursePage user={auth.user} school={school} language={lang} onOpen={navigate}/>
        :location.startsWith('/today/')&&auth.user?<LessonDayPage lessonId={location.slice(7)} user={auth.user} school={school} language={lang} onOpen={navigate}/>
        :location==='/topics'?<Redirect to="/course"/>
        :location==='/attendance'&&auth.user?<AttendancePage user={auth.user} language={lang}/>
        :location==='/support'?<Redirect to="/"/>
        :<NotFound language={lang} goHome={()=>navigate('/dashboard')}/>}
        </Suspense>
      </div>
      {userRole&&MOBILE_NAV[userRole].length>1&&<nav className="tabbar-dock" aria-label="Mobile navigation">
        <GlassTabs className="tabbar" ariaLabel="Mobile navigation" activeKey={MOBILE_NAV[userRole].find(label=>{const item=NAV_ITEMS.find(entry=>entry.label===label);return item&&active(item.href)})??null}
          onSelect={label=>{const item=NAV_ITEMS.find(entry=>entry.label===label);if(item)navigate(item.href)}}
          items={MOBILE_NAV[userRole].map(label=>{const Icon=NAV_ICON[label];return{key:label,label:NAV_SHORT[lang][label]??navLabel(lang,label),icon:Icon?<Icon size={25}/>:null}})}/>
      </nav>}
    </main>
  </div>
 }
type NavItem={label:string;href:string;icon:typeof Home;tone:string};
const NAV_ITEMS:NavItem[]=[
  {label:'Overview',href:'/dashboard',icon:LayoutDashboard,tone:'slate'},
  {label:'Schedule',href:'/schedule',icon:CalendarCheck2,tone:'blue'},
  {label:'Check homework',href:'/check',icon:ClipboardCheck,tone:'orange'},
  {label:'Lesson room',href:'/lesson',icon:MonitorPlay,tone:'blue'},
  {label:'Topics & 3D',href:'/course',icon:Atom,tone:'violet'},
  {label:'Attendance',href:'/attendance',icon:CalendarCheck2,tone:'green'},
  {label:'Teacher workspace',href:'/teacher',icon:NotebookPen,tone:'orange'},
  {label:'Homework',href:'/classes',icon:NotebookPen,tone:'orange'},
  {label:'Classes',href:'/classes',icon:Users,tone:'teal'},
  {label:'Chemistry lab',href:'/lab',icon:FlaskConical,tone:'pink'},
  {label:'My grades',href:'/grades',icon:BookMarked,tone:'gold'},
  {label:'Trainer',href:'/trainer',icon:FlaskConical,tone:'gold'},
  {label:'Textbook library',href:'/library',icon:BookMarked,tone:'teal'},
  {label:'Family view',href:'/parent',icon:UserRound,tone:'orange'},
  {label:'School insights',href:'/school',icon:School,tone:'blue'},
  {label:'Administration',href:'/admin',icon:Settings,tone:'slate'},
  {label:'My day',href:'/workspace',icon:ListChecks,tone:'green'},
  {label:'Messages',href:'/messages',icon:MessageCircle,tone:'blue'},
  {label:'Analytics',href:'/analytics',icon:BarChart3,tone:'violet'},
  {label:'Changes',href:'/changes',icon:CalendarClock,tone:'pink'},
];
/** The platform's own admins have no separate home: «Управление» already shows the overview (owner, 9 Dec 2026). */
const OWNER_HOME_ROLES:User['role'][]=['education_admin','ministry_admin','platform_superadmin'];
const ROLE_NAV:Record<User['role'],string[]>={
  student:['Overview','Schedule','Lesson room','Trainer','Chemistry lab','Homework','My grades','Textbook library'],
  teacher:['Overview','My day','Schedule','Check homework','Messages','Teacher workspace','Textbook library'],
  parent:['Overview','Schedule','Family view','Messages','Textbook library'],
  school_director:['Overview','School insights','Classes','Schedule','Attendance','Changes','Analytics'],
  school_admin:['Overview','School insights','Classes','Schedule','Attendance','Changes','Analytics'],
  education_admin:['Administration'],
  ministry_admin:['Administration'],
  platform_superadmin:['Administration'],
};
/** Phone bottom bar: the five most used sections of each role (the rest are in the ☰ menu). */
const MOBILE_NAV:Record<User['role'],string[]>={
  student:['Overview','Trainer','Homework','My grades','Chemistry lab'],
  teacher:['Overview','My day','Check homework','Teacher workspace','Messages'],
  parent:['Overview','Family view','Messages','Textbook library'],
  school_director:['Overview','School insights','Classes','Schedule','Attendance'],
  school_admin:['Overview','School insights','Classes','Schedule','Attendance'],
  education_admin:['Administration'],
  ministry_admin:['Administration'],
  platform_superadmin:['Administration'],
};
const NAV_SHORT:Record<Lang,Record<string,string>>={
  Uzbek:{'Check homework':'Vazifalar',Schedule:'Jadval',Support:'Yordam','My grades':'Baholar',Trainer:'Trenajyor',Overview:'Bosh sahifa','Lesson room':'Dars','Topics & 3D':'Mavzu','Chemistry lab':'3D','Attendance':'Davomat','Teacher workspace':'Kabinet',Homework:'Vazifalar','Textbook library':'Kitoblar','Interactive board':'Doska','Family view':'Oila','School insights':'Maktab',Classes:'Sinflar',Administration:'Boshqaruv','My day':'Kunim',Messages:'Xabarlar',Analytics:'Tahlil',Finance:'To‘lov',Changes:'O‘zgarish'},
  Русский:{'Check homework':'Задания',Schedule:'Расписание',Support:'Чат','My grades':'Оценки',Trainer:'Тренажёр',Overview:'Главная','Lesson room':'Урок','Topics & 3D':'Тема','Chemistry lab':'3D','Attendance':'Давомат','Teacher workspace':'Кабинет',Homework:'Задания','Textbook library':'Книги','Interactive board':'Доска','Family view':'Семья','School insights':'Школа',Classes:'Классы',Administration:'Управление','My day':'Мой день',Messages:'Чат',Analytics:'Аналитика',Finance:'Оплаты',Changes:'Замены'},
  English:{'Check homework':'Homework',Schedule:'Timetable',Support:'Support','My grades':'Grades',Trainer:'Trainer',Overview:'Home','Lesson room':'Lesson','Topics & 3D':'Topic','Chemistry lab':'3D','Attendance':'Attendance','Teacher workspace':'Cabinet',Homework:'Homework','Textbook library':'Books','Interactive board':'Board','Family view':'Family','School insights':'School',Classes:'Classes',Administration:'Admin','My day':'My day',Messages:'Chat',Analytics:'Analytics',Finance:'Payments',Changes:'Changes'},
};
function navLabel(lang:Lang,label:string){return NAV_LABELS[lang][label]??NAV_LABELS.English[label]??label}
function RoleBlocked({language,role,goHome}:{language:Lang;role:User['role'];goHome:()=>void}){
  return <div className="empty-state">
    <span className="empty-icon"><ShieldCheck/></span>
    <h2>{language==='Uzbek'?'Bu bo‘lim sizning rolingiz uchun emas':language==='Русский'?'Этот раздел не для вашей роли':'This section is not for your role'}</h2>
    <p>{`${authCopy(language).role}: ${getRoleLabel(language,role)}.`}</p>
    <button className="btn primary" onClick={goHome}><Home size={16}/>{authCopy(language).home}</button>
  </div>;
}
type HomeAction={label:Record<Lang,string>;description:Record<Lang,string>;path:string;icon:typeof Home;tone:string};
const L=(uz:string,ru:string,en:string):Record<Lang,string>=>({Uzbek:uz,Русский:ru,English:en});
const HOME_ACTIONS:Record<User['role'],HomeAction[]>={
 student:[
  {label:L('Uy vazifalari','Домашние задания','Homework'),description:L('Daftar rasmini yuboring va bahoni ko‘ring.','Отправьте фото тетради и смотрите оценку.','Send notebook photos and see your grade.'),path:'/classes',icon:NotebookPen,tone:'orange'},
  {label:L('3D studiya','3D-студия','3D studio'),description:L('Kimyo, fizika, matematika, biologiya, geografiya — hammasi 3D da.','Химия, физика, математика, биология, география — всё в 3D.','Chemistry, physics, maths, biology, geography — all in 3D.'),path:'/lab',icon:FlaskConical,tone:'pink'},
  {label:L('Darsliklar','Учебники','Textbooks'),description:L('7-sinf darsliklari va daftarlar.','Учебники и тетради 7 класса.','Grade 7 textbooks and workbooks.'),path:'/library',icon:BookMarked,tone:'teal'},
 ],
 teacher:[
  {label:L('Mening kunim','Мой день','My day'),description:L('Bugungi darslar: xona va mavzu.','Уроки на сегодня: кабинет и тема.','Today’s lessons: room and topic.'),path:'/workspace',icon:CalendarCheck2,tone:'green'},
  {label:L('Uy vazifalari','Домашние задания','Homework'),description:L('Daftar rasmlarini tekshiring yoki o‘z topshirig‘ingizni bering.','Проверьте фото тетрадей или дайте своё задание.','Check notebook photos or give your own task.'),path:'/check',icon:NotebookPen,tone:'orange'},
  {label:L('Darsliklar','Учебники','Textbooks'),description:L('Darslikni ochib, sinfga ko‘rsating.','Откройте учебник и покажите классу.','Open a textbook and show the class.'),path:'/library',icon:BookMarked,tone:'teal'},
 ],
 parent:[
  {label:L('Farzandim','Мой ребёнок','My child'),description:L('Baholar va uy vazifalari.','Оценки и домашние задания.','Grades and homework.'),path:'/parent',icon:Users,tone:'orange'},
  {label:L('Darsliklar','Учебники','Textbooks'),description:L('Birga o‘qish uchun.','Читать вместе с ребёнком.','Read together.'),path:'/library',icon:BookMarked,tone:'teal'},
 ],
 school_director:[
  {label:L('Maktab boshqaruvi','Управление школой','School'),description:L('Sinflar, o‘qituvchilar va o‘quvchilar.','Классы, учителя и ученики.','Classes, teachers and students.'),path:'/school',icon:School,tone:'blue'},
  {label:L('Sinflar','Классы','Classes'),description:L('Sinf ro‘yxatlari va topshiriqlar.','Списки классов и задания.','Class lists and assignments.'),path:'/classes',icon:Users,tone:'teal'},
  {label:L('Davomat','Давомат','Attendance'),description:L('Sinflar bo‘yicha davomat.','Посещаемость по классам.','Attendance by class.'),path:'/attendance',icon:CalendarCheck2,tone:'green'},
 ],
 school_admin:[
  {label:L('Maktab boshqaruvi','Управление школой','School'),description:L('Sinflar, o‘qituvchilar va o‘quvchilar.','Классы, учителя и ученики.','Classes, teachers and students.'),path:'/school',icon:School,tone:'blue'},
  {label:L('Sinflar','Классы','Classes'),description:L('Sinf ro‘yxatlari va topshiriqlar.','Списки классов и задания.','Class lists and assignments.'),path:'/classes',icon:Users,tone:'teal'},
  {label:L('Davomat','Давомат','Attendance'),description:L('Sinflar bo‘yicha davomat.','Посещаемость по классам.','Attendance by class.'),path:'/attendance',icon:CalendarCheck2,tone:'green'},
 ],
 education_admin:[{label:L('Maktablar','Школы','Schools'),description:L('Maktablarni yarating va boshqaring.','Создавайте школы и управляйте ими.','Create and manage schools.'),path:'/admin',icon:Settings,tone:'slate'}],
 ministry_admin:[{label:L('Maktablar','Школы','Schools'),description:L('Maktablarni yarating va boshqaring.','Создавайте школы и управляйте ими.','Create and manage schools.'),path:'/admin',icon:Settings,tone:'slate'}],
 platform_superadmin:[{label:L('Maktablar','Школы','Schools'),description:L('Maktablarni yarating va boshqaring.','Создавайте школы и управляйте ими.','Create and manage schools.'),path:'/admin',icon:Settings,tone:'slate'}],
};
const HOME_STEPS:Partial<Record<User['role'],Record<Lang,string[]>>>={
 teacher:{
  Uzbek:['Davomatni fan bo‘yicha belgilang','Bugungi dars kartasidan onlayn darsni boshlang','Bugungi mavzuni 3D da ko‘rsating','Uy vazifasini tekshiring — u sinfga o‘zi boradi'],
  Русский:['Отметьте давомат по своему предмету','Начните онлайн-урок с карточки сегодняшнего урока','Покажите сегодняшнюю тему в 3D','Проверьте домашку — она уходит классу сама'],
  English:['Mark attendance for your subject','Start the online lesson from today’s card','Show today’s topic in 3D','Check homework — it goes to the class by itself'],
 },
 school_director:{
  Uzbek:['O‘qituvchi va o‘quvchilarni qo‘shing (Excel’dan ham)','Login va parollarni chop etib tarqating','Dars jadvalini to‘ldiring yoki zavuchga topshiring','Bosh sahifada maktabda bugun nima bo‘layotganini kuzating'],
  Русский:['Добавьте учителей и учеников (можно из Excel)','Распечатайте и раздайте логины и пароли','Заполните расписание или поручите завучу','Смотрите на главной, что идёт в школе сегодня'],
  English:['Add teachers and students (Excel works)','Print and hand out logins and passwords','Fill in the timetable or ask the deputy','Watch what is happening at school today on the overview'],
 },
 school_admin:{
  Uzbek:['Dars jadvalini to‘ldiring va yangilab boring','Davomat va baholarni sinflar bo‘yicha tekshiring','O‘quvchilarni qo‘shing, parolni tiklang','O‘qituvchilar darslarini bosh sahifada kuzating'],
  Русский:['Ведите расписание уроков и звонков','Проверяйте давомат и оценки по классам','Добавляйте учеников, сбрасывайте пароли','Следите за уроками учителей на главной'],
  English:['Keep the lesson and bell timetable','Check attendance and grades by class','Add students, reset passwords','Follow teachers’ lessons on the overview'],
 },
 parent:{
  Uzbek:['Bosh sahifada farzandingizning bugungi darslari','«Oila kabineti»da baholar va davomat','Uy vazifasi topshirilganini tekshiring','Savol bo‘lsa, maktabga ilova ichida yozing'],
  Русский:['На главной — уроки ребёнка на сегодня','В «Кабинете семьи» — оценки и посещаемость','Проверьте, сдана ли домашка','Вопросы — школе прямо в приложении'],
  English:['The overview shows your child’s lessons today','Grades and attendance are in the Family view','Check that homework is handed in','Write to the school in the app'],
 },
 student:{
  Uzbek:['Bosh sahifada bugungi darslaringizni ko‘ring','Darsga kiring: kamera va mikrofonni yoqing','Mavzuni 3D da o‘rganing va testni bajaring','Uy vazifasini daftar rasmi bilan yuboring'],
  Русский:['Посмотрите уроки на сегодня на главной','Войдите на урок: включите камеру и микрофон','Изучите тему в 3D и пройдите тест','Отправьте домашнее задание фото тетради'],
  English:['See today’s lessons on the overview','Join: turn on camera and microphone','Study the topic in 3D and take the quiz','Send homework as notebook photos'],
 },
};
function RoleOverviewPage({user,school,language,onOpen}:{user:User;school:SchoolData;language:Lang;onOpen:(path:string)=>void}){
 const membership=school.memberships[0];
 const hour=new Date().getHours();
 const greeting=hour<12?L('Xayrli tong','Доброе утро','Good morning'):hour<18?L('Xayrli kun','Добрый день','Good afternoon'):L('Xayrli kech','Добрый вечер','Good evening');
 const locale=language==='Uzbek'?'uz-UZ':language==='Русский'?'ru-RU':'en-US';
 const now=new Date();
 // Browsers often lack Uzbek month names, so they are spelled out here.
 const today=language==='Uzbek'
  ?`${['Yakshanba','Dushanba','Seshanba','Chorshanba','Payshanba','Juma','Shanba'][now.getDay()]}, ${now.getDate()}-${['yanvar','fevral','mart','aprel','may','iyun','iyul','avgust','sentabr','oktabr','noyabr','dekabr'][now.getMonth()]}`
  :now.toLocaleDateString(locale,{weekday:'long',day:'numeric',month:'long'});
 const actions=HOME_ACTIONS[user.role];
 // Online lesson and school management have their own tabs: the overview only shows today.
 const rest=user.role==='parent'?actions:[];
 const steps=HOME_STEPS[user.role]?.[language];
 const manager=user.role==='school_director'||user.role==='school_admin';
 return <section className="home" data-locale-preserve="true">
  <div className="home-hero">
   <div className="home-hero-text">
    <span className="home-date">{today}</span>
    <h1>{greeting[language]}, {user.username}</h1>
    <p>{getRoleLabel(language,user.role)}{membership?.schoolName?` · ${membership.schoolName}`:''}</p>
   </div>
  </div>
  {(user.role==='school_director'||user.role==='school_admin')&&membership?.schoolId
   ?<SchoolSetupPath schoolId={membership.schoolId} language={language} hideWhenDone onOpen={target=>onOpen(target==='schedule'?'/schedule':`/school?tab=${target}`)}/>
   :<HomeGuide userId={user.id} role={user.role} language={language} onOpen={onOpen}/>}
  {manager?<>
   {/* The director opens the app and sees today at school first: classes, lessons, who is absent. */}
   <TodayLessons language={language} onOpen={onOpen} role={user.role}/>
   <HomeStats role={user.role} schoolId={membership?.schoolId} language={language} onOpen={onOpen}/>
  </>:<>
   <HomeStats role={user.role} schoolId={membership?.schoolId} language={language} onOpen={onOpen}/>
   {['teacher','student','parent'].includes(user.role)&&<TodayLessons language={language} onOpen={onOpen} role={user.role}/>}
  </>}
  {rest.length>0&&<>
   <h2 className="home-section-title">{language==='Uzbek'?'Bo‘limlar':language==='Русский'?'Разделы':'Sections'}</h2>
   <div className="home-tiles">
    {rest.map(action=><button type="button" key={action.path+action.label.English} className={`home-tile tone-${action.tone}`} onClick={()=>onOpen(action.path)}>
     <span className="home-tile-icon"><action.icon/></span>
     <b>{action.label[language]}</b>
     <span>{action.description[language]}</span>
     <ArrowRight className="home-go"/>
    </button>)}
   </div>
  </>}
  {['platform_superadmin','education_admin','ministry_admin'].includes(user.role)&&<OwnerOverview language={language} onOpenSchool={item=>onOpen(`/admin?school=${item.id}&name=${encodeURIComponent(item.name)}`)} onNewSchool={()=>onOpen('/admin?new=1')}/>}
  {school.status==='ready'&&<AnnouncementsPanel school={school} user={user} language={language}/>}
  {user.role==='student'&&<RepeatToday language={language}/>}
  {user.role==='student'&&<StudentPulse language={language} onOpen={onOpen}/>}
  {user.role==='teacher'&&<><h2 className="home-section-title">{language==='Uzbek'?'Mening statistikam':language==='Русский'?'Моя статистика':'My statistics'}</h2><StatsSection language={language}/></>}
  {school.status==='ready'&&!school.hasMembership&&!['platform_superadmin','education_admin','ministry_admin'].includes(user.role)&&<div className="notice"><Info size={16}/><span>{language==='Uzbek'?'Hisobingiz hali maktabga biriktirilmagan. Maktab administratoriga murojaat qiling.':language==='Русский'?'Аккаунт ещё не привязан к школе. Обратитесь к администратору школы.':'Your account is not linked to a school yet. Contact the school administrator.'}</span></div>}
 </section>
}
function PageHeading({eyebrow,title,subtitle,children}:{eyebrow:string;title:string;subtitle:string;children?:ReactNode}){return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1>{subtitle&&<p className="page-subtitle">{subtitle}</p>}</div>{children&&<div className="row">{children}</div>}</div>}
function Panel({children,className='',style}:{children:ReactNode;className?:string;style?:CSSProperties}){return <section className={`panel ${className}`} style={style}>{children}</section>}
function Metric({label,value,note,icon:Icon}:{label:string;value:string;note:string;icon:typeof Home}){return <Panel><div className="metric"><div><div className="metric-label">{label}</div><div className="metric-value">{value}</div><div className="metric-note">{note}</div></div><div className="metric-icon"><Icon/></div></div></Panel>}
function LibraryPage({schoolId,ui,progress,saved,onOpen}:{schoolId?:string;ui:Lang;progress:Record<string,number>;saved:string[];onOpen:(id:string)=>void}){
 const [search,setSearch]=useState('');const [subject,setSubject]=useState('All subjects');const [language,setLanguage]=useState('All languages');const [year,setYear]=useState('Any year');const [author,setAuthor]=useState('All authors');const [importOpen,setImportOpen]=useState(false);const [selectedFile,setSelectedFile]=useState('');const [importDraft,setImportDraft]=useState({title:'',subject:'',language:'Uzbek',year:'2024–25'});const [imported,setImported]=useSavedState('authorized-file-metadata',{title:'',subject:'',language:'',year:'',file:''});
 const LIB:Record<string,[string,string]>={'All subjects':['Все предметы','Barcha fanlar'],'All languages':['Все языки','Barcha tillar'],'All authors':['Все авторы','Barcha mualliflar'],'Any year':['Любой год','Istalgan yil'],Mathematics:['Математика','Matematika'],Physics:['Физика','Fizika'],Biology:['Биология','Biologiya'],Chemistry:['Химия','Kimyo'],Uzbek:['Узбекский','O‘zbekcha'],Russian:['Русский','Ruscha'],English:['Английский','Inglizcha']};const lib=(v:string)=>ui==='Русский'?(LIB[v]?.[0]??v):ui==='Uzbek'?(LIB[v]?.[1]??v):v;
 const subjects=['All subjects',...Array.from(new Set(BOOKS.map(b=>b.subject)))];const authors=['All authors',...Array.from(new Set(BOOKS.map(b=>b.author)))];const filtered=BOOKS.filter(b=>(subject==='All subjects'||b.subject===subject)&&(language==='All languages'||b.language===language)&&(year==='Any year'||b.year===year)&&(author==='All authors'||b.author===author)&&`${b.title} ${b.subject} ${b.author}`.toLowerCase().includes(search.toLowerCase()));
 return <><PageHeading eyebrow={ui==='Русский'?'7 класс · школьная библиотека':ui==='Uzbek'?'7-sinf · maktab kutubxonasi':'Grade 7 · school library'} title={ui==='Русский'?'Библиотека учебников':ui==='Uzbek'?'Darsliklar kutubxonasi':'Textbook library'} subtitle={ui==='Русский'?'Учебники и рабочие тетради 7 класса.':ui==='Uzbek'?'7-sinf darsliklari va daftarlari.':'Grade 7 textbooks and workbooks.'}/><div className="filters"><div className="control"><label htmlFor="library-search">{ui==='Русский'?'Поиск':ui==='Uzbek'?'Qidiruv':'Search'}</label><input id="library-search" value={search} onChange={e=>setSearch(e.target.value)} placeholder={ui==='Русский'?'Например: биология':ui==='Uzbek'?'Masalan: biologiya':'e.g. biology'}/></div><div className="control"><label htmlFor="filter-subject">{ui==='Русский'?'Предмет':ui==='Uzbek'?'Fan':'Subject'}</label><Select id="filter-subject" value={subject} onChange={e=>setSubject(e.target.value)}>{subjects.map(s=><option key={s} value={s}>{lib(s)}</option>)}</Select></div><div className="control"><label htmlFor="filter-language">{ui==='Русский'?'Язык':ui==='Uzbek'?'Til':'Language'}</label><Select id="filter-language" value={language} onChange={e=>setLanguage(e.target.value)}>{['All languages','Uzbek','Russian','English'].map(v=><option key={v} value={v}>{lib(v)}</option>)}</Select></div><div className="control"><label htmlFor="filter-author">{ui==='Русский'?'Автор':ui==='Uzbek'?'Muallif':'Author'}</label><Select id="filter-author" value={author} onChange={e=>setAuthor(e.target.value)}>{authors.map(a=><option key={a} value={a}>{lib(a)}</option>)}</Select></div><div className="control"><label htmlFor="filter-year">{ui==='Русский'?'Год':ui==='Uzbek'?'Yil':'Year'}</label><Select id="filter-year" value={year} onChange={e=>setYear(e.target.value)}><option value="Any year">{lib('Any year')}</option><option value="2026">2026</option></Select></div></div>
 <Suspense fallback={null}><SchoolBooks schoolId={schoolId} language={ui}/></Suspense>
 {schoolId&&<h2 className="home-section-title">{ui==='Русский'?'Учебники EDUVERSE':ui==='Uzbek'?'EDUVERSE darsliklari':'EDUVERSE textbooks'}</h2>}
 <div className="row-between" style={{marginBottom:12}}><span className="muted">{filtered.length} {ui==='Русский'?'учебников':ui==='Uzbek'?'ta darslik':'books'}</span><span className="muted"><Bookmark size={13}/> {saved.length} {ui==='Русский'?'закладок':ui==='Uzbek'?'ta xatcho‘p':'bookmarks'}</span></div>
 
 {filtered.length?<div className="grid grid-3">{filtered.map(b=><Panel key={b.id} className="book-card"><button type="button" className={`book-cover ${b.tone}`} onClick={()=>onOpen(b.id)} aria-label={b.title}>{b.pdf?<img src={`/books/covers/${b.id}.jpg`} alt={b.title} loading="lazy"/>:<span className="cover-title">{b.title}</span>}</button><div className="book-info"><span className="tag blue">{lib(b.subject)}</span><h3 className="book-title">{b.title}</h3><p>{lib(b.language)} · {b.author} · {b.year}</p><div className="progress-track"><div className="progress-fill" style={{width:`${Math.min(100,(progress[b.id]??0)*2)}%`}}/></div><div className="row-between" style={{marginTop:12}}><span className="muted">{progress[b.id]?`${ui==='Русский'?'Стр.':ui==='Uzbek'?'Bet':'Page'} ${progress[b.id]}`:''}</span><button className="btn small primary" onClick={()=>onOpen(b.id)}>{ui==='Русский'?'Открыть':ui==='Uzbek'?'Ochish':'Open'}</button></div></div></Panel>)}</div>:<Panel><div className="stack" style={{textAlign:'center',padding:25}}><Search size={24} color="#73828d"/><h3>{ui==='Uzbek'?'Hech narsa topilmadi':ui==='English'?'Nothing found':'Ничего не найдено'}</h3><span className="muted">{ui==='Uzbek'?'Filtrlarni o‘zgartiring.':ui==='English'?'Change the filters.':'Измените фильтры или поищите другой предмет.'}</span><button className="btn" onClick={()=>{setSearch('');setSubject('All subjects');setLanguage('All languages')}}>{ui==='Русский'?'Сбросить фильтры':ui==='Uzbek'?'Filtrlarni tozalash':'Clear filters'}</button></div></Panel>}
 {importOpen&&<Modal title="Import an authorized textbook" close={()=>setImportOpen(false)}><div className="stack"><div className="notice"><ShieldCheck/>Local file selection only. Nothing is uploaded. Use only files you are authorized to access.</div><div className="control"><label htmlFor="local-file">Choose a PDF or EPUB</label><input id="local-file" type="file" accept=".pdf,.epub,application/pdf" onChange={e=>setSelectedFile(e.target.files?.[0]?.name??'')}/></div>{selectedFile&&<div className="callout"><b>Selected locally:</b> {selectedFile}<br/>Metadata preview only. Reader parsing is not part of this prototype.</div>}<div className="grid grid-2"><Field label="Book title" value={importDraft.title} onChange={v=>setImportDraft({...importDraft,title:v})} placeholder="Enter title"/><Field label="Subject" value={importDraft.subject} onChange={v=>setImportDraft({...importDraft,subject:v})} placeholder="e.g. Mathematics"/><div className="control"><label>Language</label><Select value={importDraft.language} onChange={e=>setImportDraft({...importDraft,language:e.target.value})}><option>Uzbek</option><option>Russian</option><option>English</option></Select></div><Field label="Academic year" value={importDraft.year} onChange={v=>setImportDraft({...importDraft,year:v})} placeholder="e.g. 2024–25"/></div><div className="row"><button className="btn primary" disabled={!importDraft.title.trim()} onClick={()=>{setImported({...importDraft,file:selectedFile||'No file selected'});setImportOpen(false);setSelectedFile('')}}>Save local metadata demo</button><button className="btn" onClick={()=>setImportOpen(false)}>Cancel</button></div></div></Modal>}
 </>
}
function Field({label,placeholder,value,onChange}:{label:string;placeholder?:string;value?:string;onChange?:(v:string)=>void}){return <div className="control"><label>{label}</label><input placeholder={placeholder} value={value} onChange={e=>onChange?.(e.target.value)}/></div>}
function ReaderPage({language,book,page,setPage,saved,setSaved,note,setNote}:{language:string;book:Book;page:number;setPage:(p:number)=>void;saved:string[];setSaved:(v:string[])=>void;note:string;setNote:(v:string)=>void}){
  const [pdfRange]=useState<{from:number;to:number}|null>(()=>{try{const raw=book.pdf?localStorage.getItem(`eduverse:pdf-range:${book.pdf}`):null;const m=raw?.match(/^(\d+)-(\d+)$/);return m?{from:Number(m[1]),to:Number(m[2])}:null}catch{return null}});
  const [zoom,setZoom]=useState(15);const [query,setQuery]=useState('');const [fullscreen,setFullscreen]=useState(false);const [message,setMessage]=useState('');const [highlights,setHighlights]=useSavedState<string[]>('highlights',[]);const key=`${book.id}:${page}`;const isSaved=saved.includes(key);const isHighlighted=highlights.includes(key);
 const chapter=book.chapters[Math.min(book.chapters.length-1,Math.floor((page-1)/8))];
 const sampleSearchText='demonstration lesson question investigate together known needs to be found representation clearer school garden 24 seedlings 4 equal rows relationship drawing table number sentence strategy calculating answer reasonable explain reasoning classmate mathematical idea';
 const searchMatch=!!query.trim()&&sampleSearchText.includes(query.trim().toLowerCase());
   useEffect(()=>{
    if(!fullscreen||!document.documentElement.requestFullscreen)return;
    document.documentElement.requestFullscreen().catch(()=>{});
    return()=>{if(document.fullscreenElement&&document.exitFullscreen)document.exitFullscreen().catch(()=>{})};
   },[fullscreen]);
 function toggleSave(){setSaved(isSaved?saved.filter(x=>x!==key):[...saved,key]);setMessage(isSaved?'Bookmark removed':'Bookmark saved on this device');setTimeout(()=>setMessage(''),1800)}
 const RL:Record<string,[string,string]>={Mathematics:['Математика','Matematika'],Physics:['Физика','Fizika'],Biology:['Биология','Biologiya'],Chemistry:['Химия','Kimyo'],Russian:['на русском','rus tilida'],Uzbek:['на узбекском','o‘zbek tilida'],English:['на английском','ingliz tilida']};const rl=(v:string)=>language==='Русский'?(RL[v]?.[0]??v):language==='Uzbek'?(RL[v]?.[1]??v):v;
 return <><PageHeading eyebrow={`${rl(book.subject)} · ${language==='Русский'?'7 класс':language==='Uzbek'?'7-sinf':'Grade 7'} · ${rl(book.language)}`} title={book.title} subtitle={`${book.author} · ${book.year}`}><button className="btn" onClick={()=>setFullscreen(!fullscreen)}><Monitor/> {fullscreen?(language==='Русский'?'Выйти из полного экрана':language==='Uzbek'?'To‘liq ekrandan chiqish':'Exit full screen'):(language==='Русский'?'Во весь экран':language==='Uzbek'?'To‘liq ekran':'Full screen')}</button></PageHeading>
 {book.pdf?(
    <div className="reader-pdf">{pdfRange&&(()=>{const pages=pdfRange.from===pdfRange.to?String(pdfRange.from):`${pdfRange.from}–${pdfRange.to}`;return <div className="notice" style={{marginBottom:10}}><Info/>{language==='Русский'?`Открыта только сегодняшняя тема, стр. ${pages}`:language==='Uzbek'?`Faqat bugungi mavzu ochiq, ${pages}-bet`:`Only today’s topic is open, p. ${pages}`}</div>})()}<Suspense fallback={<LoadingBlock language={language}/>}><PdfViewer url={book.pdf} title={book.title} language={language} range={pdfRange}/></Suspense></div>
  ):(
  <>
   <div className="notice" style={{marginBottom:12}}><Info/>Sample page content is original demonstration material, not an official textbook excerpt.</div>
  <div className="reader-layout">
  <Panel className="reader-side reader-toc"><h3>Chapters</h3><div className="stack">{book.chapters.map((c,i)=><button key={c} className={`btn small ${Math.floor((page-1)/8)===i?'subtle':''}`} style={{justifyContent:'flex-start',textAlign:'left',height:'auto',lineHeight:1.4}} onClick={()=>setPage(i*8+1)}>{String(i+1).padStart(2,'0')} · {c}</button>)}</div><hr style={{border:0,borderTop:'1px solid #e7eaea',margin:'16px 0'}}/><div className="section-head"><h3>Pages</h3><span className="muted">1–32</span></div><div className="stack" style={{gridTemplateColumns:'repeat(3,1fr)',gap:6}}>{[1,2,3,4,5,6].map(n=><button className={`thumb ${page===n?'active':''}`} key={n} onClick={()=>setPage(n)}><span>Page {n}</span><i/><i/><i/></button>)}</div></Panel>
   <div><div className="row-between" style={{marginBottom:10,flexWrap:'wrap'}}><div className="row"><button aria-label="Previous page" className="btn small" onClick={()=>setPage(Math.max(1,page-1))}><ChevronLeft/></button><span className="muted">Page {page} of 32</span><button aria-label="Next page" className="btn small" onClick={()=>setPage(Math.min(32,page+1))}><ChevronRight/></button><button className={`btn small ${isSaved?'subtle':''}`} onClick={toggleSave}><Bookmark/> {isSaved?'Saved':'Bookmark'}</button><button className={`btn small ${isHighlighted?'subtle':''}`} onClick={()=>setHighlights(isHighlighted?highlights.filter(x=>x!==key):[...highlights,key])}><Highlighter/> {isHighlighted?'Highlighted':'Highlight'}</button></div><div className="row"><button className="btn small" aria-label="Zoom out" onClick={()=>setZoom(Math.max(12,zoom-1))}><ZoomOut/></button><span className="muted">{zoom+1} pt</span><button className="btn small" aria-label="Zoom in" onClick={()=>setZoom(Math.min(22,zoom+1))}><ZoomIn/></button></div></div>
    <article data-locale-preserve="true" className={`reader-page ${isHighlighted?'is-highlighted':''}`} style={{fontSize:zoom}}><div className="eyebrow">Chapter {Math.floor((page-1)/8)+1} · {chapter}</div><h2>{page===1?chapter:`Exploring ${chapter.toLowerCase()}`}</h2><p>In this demonstration lesson, we begin with a question we can investigate together. Notice what is known, what needs to be found, and which representation might make the relationship clearer.</p><div className="callout" style={{fontFamily:'DM Sans,sans-serif',margin:'18px 0'}}><b>Think it through</b><br/>A school garden has 24 seedlings arranged in 4 equal rows. How many seedlings are in each row? Show the relationship with a drawing, a table, or a number sentence.</div><p>One useful strategy is to organise information before calculating. A clear model helps us check whether the answer is reasonable and explain how we reached it.</p><p>Try the example on paper. Then compare your reasoning with a classmate. Different methods can describe the same mathematical idea.</p><div style={{borderTop:'1px solid #e6e8e5',paddingTop:14,fontFamily:'DM Sans,sans-serif'}}><span className="tag gold">Original sample material · {book.language} source</span><span className="tag" style={{marginLeft:6}}>Grade 7</span></div><div className="page-number">{page} · EDUVERSE UZ sample reader</div></article>
   <div className="row-between" style={{marginTop:10}}><div className="row"><button className="btn small" onClick={()=>setPage(Math.max(1,page-1))}><ArrowLeft/> Previous</button><button className="btn small" onClick={()=>setPage(Math.min(32,page+1))}>Next page <ArrowRight/></button></div><span className="muted">{message}</span></div>
  </div>
   <Panel className="reader-side reader-notes"><h3>In-book search</h3><div className="control"><label htmlFor="inside-search">Find on this page</label><input id="inside-search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search words"/></div><p className="muted" style={{marginTop:7}}>{query?searchMatch?`Match found in this sample page for “${query}”.`:`No match for “${query}” in the available sample text.`:'Search is limited to the available sample page text.'}</p><hr style={{border:0,borderTop:'1px solid #e7eaea',margin:'16px 0'}}/><h3>My note</h3><div className="control"><label htmlFor="reading-note">Private device note</label><textarea id="reading-note" value={note} onChange={e=>setNote(e.target.value)} placeholder="Write a thought about this page…"/></div><span className="muted">Saved locally as you type.</span><hr style={{border:0,borderTop:'1px solid #e7eaea',margin:'16px 0'}}/><div className="tag blue"><Bookmark size={12}/> {saved.filter(k=>k.startsWith(book.id+':')).length} bookmarks in this book</div></Panel>
 </div>
  </>
  )}</>
}
function Modal({title,children,close}:{title:string;children:ReactNode;close:()=>void}){
 const [closing,requestClose]=useClosable(close);
 const boxRef=useRef<HTMLElement>(null);
 useDismiss(true,requestClose,[boxRef]);
 return <div className={`modal-backdrop ${closing?'is-closing':''}`} role="presentation"><section ref={boxRef} className="modal" role="dialog" aria-modal="true" aria-label={title}><div className="row-between" style={{marginBottom:15}}><h2>{title}</h2><button className="btn small" onClick={requestClose} aria-label="Close"><X/></button></div>{children}</section></div>}
function BoardPage(){
 const canvasRef=useRef<HTMLCanvasElement|null>(null);const drawing=useRef(false);const last=useRef<{x:number;y:number}|null>(null);const shapeStart=useRef<{x:number;y:number}|null>(null);const shapeBase=useRef<ImageData|null>(null);
  const [tool,setTool]=useState('pen');const [color,setColor]=useState('#344f67');const [width,setWidth]=useState(3);const [history,setHistory]=useState<string[]>([]);const [redo,setRedo]=useState<string[]>([]);const [saved,setSaved]=useSavedState('board-image','');const [topic,setTopic]=useSavedState('board-topic','Ratios: comparing quantities');const [quiz,setQuiz]=useState(false);const [poll,setPoll]=useState(false);const [vote,setVote]=useState('');const [boardZoom,setBoardZoom]=useState(100);const [presenting,setPresenting]=useState(false);const [timerRunning,setTimerRunning]=useState(false);const [timerSeconds,setTimerSeconds]=useState(0);
 const getCanvas=()=>canvasRef.current;
  useEffect(()=>{if(!timerRunning)return;const timer=window.setInterval(()=>setTimerSeconds(s=>s+1),1000);return()=>window.clearInterval(timer)},[timerRunning]);
 useEffect(()=>{const canvas=getCanvas();if(!canvas)return;const ctx=canvas.getContext('2d');if(!ctx)return;ctx.fillStyle='#ffffff';ctx.fillRect(0,0,canvas.width,canvas.height);if(saved){const image=new Image();image.onload=()=>ctx.drawImage(image,0,0,canvas.width,canvas.height);image.src=saved}},[]);
 const snapshot=()=>{const c=getCanvas();if(c){setHistory(h=>[...h.slice(-18),c.toDataURL()]);setRedo([])}};
 function point(e:React.PointerEvent<HTMLCanvasElement>){const r=e.currentTarget.getBoundingClientRect();return{x:(e.clientX-r.left)*(e.currentTarget.width/r.width),y:(e.clientY-r.top)*(e.currentTarget.height/r.height)}}
  function start(e:React.PointerEvent<HTMLCanvasElement>){if(tool==='text'){const label=window.prompt('Text to place on board');if(label){const c=getCanvas(),ctx=c?.getContext('2d');if(c&&ctx){snapshot();ctx.fillStyle=color;ctx.font='20px DM Sans';ctx.fillText(label,point(e).x,point(e).y);setSaved(c.toDataURL())}}return}drawing.current=true;e.currentTarget.setPointerCapture(e.pointerId);snapshot();last.current=point(e);if(tool==='line'||tool==='shape'){shapeStart.current=point(e);const c=getCanvas(),ctx=c?.getContext('2d');shapeBase.current=ctx?.getImageData(0,0,c!.width,c!.height)??null}}
  function move(e:React.PointerEvent<HTMLCanvasElement>){if(!drawing.current)return;const c=getCanvas(),ctx=c?.getContext('2d');if(!c||!ctx)return;const p=point(e);if((tool==='line'||tool==='shape')&&shapeStart.current&&shapeBase.current){const origin=shapeStart.current;ctx.putImageData(shapeBase.current,0,0);ctx.strokeStyle=color;ctx.lineWidth=width;ctx.lineCap='round';ctx.beginPath();if(tool==='line'){ctx.moveTo(origin.x,origin.y);ctx.lineTo(p.x,p.y);ctx.stroke()}else{ctx.strokeRect(origin.x,origin.y,p.x-origin.x,p.y-origin.y)}return}if(!last.current)return;ctx.beginPath();ctx.moveTo(last.current.x,last.current.y);ctx.lineTo(p.x,p.y);ctx.lineCap='round';ctx.lineJoin='round';ctx.strokeStyle=tool==='eraser'?'#ffffff':tool==='highlighter'?`${color}65`:color;ctx.lineWidth=tool==='eraser'?width*5:tool==='highlighter'?width*5:width;ctx.stroke();last.current=p}
  function stop(){drawing.current=false;last.current=null;shapeStart.current=null;shapeBase.current=null;const c=getCanvas();if(c)setSaved(c.toDataURL())}
  function restore(stack:string[],setter:(v:string[])=>void,target:string[],targetSet:(v:string[])=>void){const c=getCanvas(),ctx=c?.getContext('2d');if(!c||!ctx||!stack.length)return;targetSet([...target,c.toDataURL()]);const im=new Image();im.onload=()=>{ctx.clearRect(0,0,c.width,c.height);ctx.drawImage(im,0,0);setSaved(c.toDataURL())};im.src=stack[stack.length-1];setter(stack.slice(0,-1))}
  function clear(){if(!window.confirm('Clear this board?'))return;snapshot();const c=getCanvas(),ctx=c?.getContext('2d');if(c&&ctx){ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);setSaved(c.toDataURL())}}
 function save(){const c=getCanvas();if(c){setSaved(c.toDataURL());window.setTimeout(()=>alert('Board saved on this device.'),10)}}
  const tools:[string,typeof Pen][]=[['pen',Pen],['highlighter',Highlighter],['eraser',Eraser],['text',FileText],['line',Minus],['shape',Shapes]];
  return <><PageHeading eyebrow="Teaching workspace" title="Interactive board" subtitle="Touch and mouse drawing · saved locally on this device"><button className={`btn ${presenting?'subtle':''}`} onClick={()=>setPresenting(!presenting)}><Presentation/> {presenting?'Exit presentation':'Presentation mode'}</button><button className="btn" onClick={()=>{if(document.fullscreenElement&&document.exitFullscreen)document.exitFullscreen();else if(document.documentElement.requestFullscreen)document.documentElement.requestFullscreen()}}><Monitor/> Fullscreen</button><button className="btn primary" onClick={save}><Save/> Save board</button></PageHeading>
 <div className="board-layout">
  <Panel className="board-tools"><div><h3>Board tools</h3><div className="tool-grid">{tools.map(([id,Icon])=><button className={`tool-btn ${tool===id?'selected':''}`} key={id} aria-label={id} title={id} onClick={()=>setTool(id)}><Icon size={16}/></button>)}</div></div><div className="control"><label htmlFor="board-color">Ink colour</label><input id="board-color" type="color" value={color} onChange={e=>setColor(e.target.value)} style={{height:35,padding:4}}/></div><div className="control"><label htmlFor="stroke-width">Stroke width · {width}</label><input id="stroke-width" type="range" min="1" max="10" value={width} onChange={e=>setWidth(Number(e.target.value))}/></div><div className="row"><button className="btn small" disabled={!history.length} onClick={()=>restore(history,setHistory,redo,setRedo)}><Undo2/> Undo</button><button className="btn small" disabled={!redo.length} onClick={()=>restore(redo,setRedo,history,setHistory)}><RotateCcw/> Redo</button></div><button className="btn small danger" onClick={clear}><Trash2/> Clear board</button><hr style={{border:0,borderTop:'1px solid #e7eaea',width:'100%'}}/><h3>Lesson context</h3><div className="control"><label htmlFor="board-topic">Board heading</label><input id="board-topic" value={topic} onChange={e=>setTopic(e.target.value)}/></div><button className="btn small" onClick={()=>setTimerRunning(!timerRunning)}><Timer/> {timerRunning?'Pause class timer':'Start class timer'}</button><div className="status-line"><Timer size={14}/> {timerRunning?'Timer running':'Timer paused'} · {String(Math.floor(timerSeconds/60)).padStart(2,'0')}:{String(timerSeconds%60).padStart(2,'0')}</div></Panel>
  <div><div className="row-between" style={{marginBottom:8}}><span className="muted">{topic}</span></div><div className="row" style={{marginBottom:8}}><button className="btn small" aria-label="Zoom out board" onClick={()=>setBoardZoom(Math.max(60,boardZoom-10))}><ZoomOut/></button><span className="muted">Board zoom · {boardZoom}%</span><button className="btn small" aria-label="Zoom in board" onClick={()=>setBoardZoom(Math.min(140,boardZoom+10))}><ZoomIn/></button></div><div className="canvas-wrap"><canvas ref={canvasRef} className="board-canvas" style={{width:`${boardZoom}%`,maxWidth:'none'}} width={1200} height={750} aria-label="Interactive drawing board" onPointerDown={start} onPointerMove={move} onPointerUp={stop} onPointerCancel={stop}/></div><div className="row-between" style={{marginTop:9}}><span className="muted">Use a mouse, stylus, or touch to write. Board state stays on this device.</span><button className="btn small" onClick={save}><Save/> Save work</button></div></div>
 </div>
 {quiz&&<Modal title="Quick check · ratios" close={()=>setQuiz(false)}><p className="muted">Sample question for presentation. Answers are not sent to a class.</p><h3>Which ratio is equivalent to 2:3?</h3>{['4:6','3:4','2:6'].map(a=><button key={a} className="answer-choice" onClick={e=>{(e.currentTarget as HTMLButtonElement).classList.add(a==='4:6'?'correct':'wrong')}}>{a}</button>)}</Modal>}
 {poll&&<Modal title="Class poll · sample" close={()=>setPoll(false)}><p className="muted">Local response simulation only. No students are connected.</p><h3>Which representation helps you most?</h3>{['A diagram','A table','A number sentence'].map(a=><button key={a} className={`answer-choice ${vote===a?'chosen':''}`} onClick={()=>setVote(a)}>{a}</button>)}{vote&&<div className="callout" style={{marginTop:12}}>Your sample vote: {vote}. Response count: 1 fictional response.</div>}</Modal>}
 </>;
}
function ClassesPage({school,user,language,onOpen}:{school:SchoolData;user:User;language:Lang;onOpen:(path:string)=>void}){
 const text=(en:string,ru:string,uz:string)=>language==='Русский'?ru:language==='Uzbek'?uz:en;
 const student=user.role==='student';
 const hasServerClasses=school.status==='ready'&&school.hasServerClasses;
 return <><PageHeading eyebrow={student?text('Homework','Домашние задания','Uy vazifalari'):text('Classes','Классы','Sinflar')} title={student?text('My homework','Мои задания','Mening vazifalarim'):text('Classes of the school','Классы школы','Maktab sinflari')} subtitle={student?text('Do the task in your notebook, photograph it and explain in your own words.','Выполните в тетради, сфотографируйте и объясните своими словами.','Daftarda bajaring, rasmga oling va o‘z so‘zingiz bilan tushuntiring.'):text('Class lists, teachers and assignments.','Списки классов, учителя и задания.','Sinf ro‘yxatlari, o‘qituvchilar va topshiriqlar.')}/>
  {hasServerClasses
   ?<ServerClassesPanel school={school} user={user} language={language} onOpen={onOpen}/>
   :school.status==='loading'?<LoadingBlock language={language}/>
   :<div className="notice"><Info/><span>{school.status==='unavailable'?text('No connection. Try again in a minute.','Нет связи. Попробуйте через минуту.','Aloqa yo‘q. Bir daqiqadan so‘ng urinib ko‘ring.'):text('You are not in a class yet. Contact the school administration.','Вас ещё не добавили в класс. Обратитесь к администрации школы.','Sizni hali sinfga qo‘shishmagan. Maktab ma’muriyatiga murojaat qiling.')}</span></div>}
 </>;
}
type TeacherTab='journal'|'class';
function TeacherPage({school,user,language,onOpen}:{school:SchoolData;user:User;language:Lang;onOpen:(path:string)=>void}){
 const text=(en:string,ru:string,uz:string)=>language==='Русский'?ru:language==='Uzbek'?uz:en;
 const [savedTab,setTab]=useSavedState<TeacherTab>('teacher-tab','journal');
 const tab:TeacherTab=(['journal','class'] as TeacherTab[]).includes(savedTab)?savedTab:'journal';
 const tabs:Array<[TeacherTab,string,ReactNode]>=[
  ['journal',text('Grades','Журнал','Jurnal'),<IconJournal size={20}/>],
  ['class',text('My class','Мой класс','Sinfim'),<IconClasses size={20}/>],
 ];
 const swipe=useSwipeTabs<TeacherTab>(tabs.map(([key])=>key),tab,setTab);
 const ready=school.status==='ready'&&school.hasServerClasses;
 return <>
  <PageHeading eyebrow={text('Teacher workspace','Кабинет учителя','O‘qituvchi kabineti')} title={tabs.find(([key])=>key===tab)?.[1]??''} subtitle=""></PageHeading>
  <GlassTabs className="cabinet-glass-tabs" ariaLabel={text('Teacher workspace','Кабинет учителя','O‘qituvchi kabineti')} activeKey={tab} progress={swipe.progress} onSelect={key=>swipe.select(key as TeacherTab)} items={tabs.map(([key,label,icon])=>({key,label,icon}))}/>
  {!ready
   ?(school.status==='loading'?<LoadingBlock language={language}/>:<div className="notice"><Info/><span>{school.status==='unavailable'?text('No connection. Try again in a minute.','Нет связи. Попробуйте через минуту.','Aloqa yo‘q. Bir daqiqadan so‘ng urinib ko‘ring.'):text('No class is linked to your account yet.','К вашему аккаунту ещё не привязан класс.','Hisobingizga hali sinf biriktirilmagan.')}</span></div>)
   :<div className={`page-stack cabinet-pane ${swipe.slideClass}`} key={tab} {...swipe.handlers} style={swipe.style}>
    {tab==='journal'&&<ClassJournal school={school} language={language}/>}
    {tab==='class'&&<><Suspense fallback={null}><HomeroomPanel language={language}/></Suspense><ServerClassesPanel school={school} user={user} language={language} onOpen={onOpen}/></>}
   </div>}
 </>;
}
function ParentPage({language,onOpen}:{language:Lang;onOpen:(path:string)=>void}){
 const text=(en:string,ru:string,uz:string)=>language==='Русский'?ru:language==='Uzbek'?uz:en;
 return <><PageHeading eyebrow={text('Family view','Кабинет семьи','Oila kabineti')} title={text('Your child’s learning','Учёба вашего ребёнка','Farzandingiz ta’limi')} subtitle={text('Grades, attendance and homework in one place.','Оценки, посещаемость и домашние задания в одном месте.','Baholar, davomat va uy vazifalari bir joyda.')}/>
  <div className="page-stack parent-stack"><ParentCabinet language={language}/>
  <ParentWeekPanel language={language} onOpen={onOpen}/></div></>;
}
function SchoolToolPage({school,language,page}:{school:SchoolData;language:Lang;page:'analytics'|'changes'}){
 const schoolId=school.memberships[0]?.schoolId;
 if(school.status!=='ready')return <LoadingBlock language={language}/>;
 if(!schoolId)return <div className="empty-state"><span className="empty-icon"><School/></span><h2>{language==='Uzbek'?'Maktab topilmadi':language==='Русский'?'Школа не найдена':'No school found'}</h2></div>;
 return page==='analytics'?<SchoolAnalyticsPage schoolId={schoolId} language={language}/>:<TimetableChangesPage schoolId={schoolId} language={language}/>;
}
type SchoolTab='overview'|'enroll'|'people'|'classes'|'books'|'calendar';
function SchoolPage({school,user,language}:{school:SchoolData;user:User;language:Lang}){
 const text=(en:string,ru:string,uz:string)=>language==='Русский'?ru:language==='Uzbek'?uz:en;
 // Always opens on the overview (the owner asked); the tab is not remembered between visits.
 const [savedTab,setTab]=useState<SchoolTab>(()=>{const asked=typeof window!=='undefined'?new URLSearchParams(window.location.search).get('tab'):null;return asked==='add'?'enroll':asked==='classes'?'classes':asked==='people'?'people':asked==='books'?'books':'overview'});
 const [,go]=useLocation();
 const openPath=(target:PathTarget)=>{if(target==='schedule'){go('/schedule');return}setTab(target==='add'?'enroll':target)};
 // Classes come right after the overview: create a class → class teacher → pupils → subject teachers.
 const tabs:Array<[SchoolTab,string,ReactNode]>=[
  ['overview',text('Overview','Обзор','Umumiy'),<LayoutDashboard size={20}/>],
  ['classes',text('Classes','Классы','Sinflar'),<IconClasses size={20}/>],
  ['enroll',text('Add people','Добавить','Qo‘shish'),<Plus size={20}/>],
  ['people',text('People','Люди школы','Odamlar'),<Users size={20}/>],
  ['books',text('Textbooks','Учебники','Darsliklar'),<BookOpen size={20}/>],
  ['calendar',text('Calendar','Календарь','Taqvim'),<CalendarCheck2 size={20}/>],
 ];
 const tab:SchoolTab=tabs.some(([key])=>key===savedTab)?savedTab:'overview';
 const swipe=useSwipeTabs<SchoolTab>(tabs.map(([key])=>key),tab,setTab);
 const schoolId=school.memberships[0]?.schoolId;
 const [revision,setRevision]=useState(0);
 return <><PageHeading eyebrow={school.memberships[0]?.schoolName??text('School','Школа','Maktab')} title={tabs.find(([key])=>key===tab)?.[1]??''} subtitle=""/>
  <GlassTabs className="cabinet-glass-tabs" ariaLabel={text('School','Школа','Maktab')} activeKey={tab} progress={swipe.progress} onSelect={key=>swipe.select(key as SchoolTab)} items={tabs.map(([key,label,icon])=>({key,label,icon}))}/>
  {school.status==='ready'&&school.hasMembership&&schoolId
   ?<div className={`page-stack cabinet-pane ${swipe.slideClass}`} key={tab} {...swipe.handlers} style={swipe.style}>
     {tab==='overview'&&<><SchoolSetupPath schoolId={schoolId} language={language} onOpen={openPath}/><DirectorDashboard schoolId={schoolId} language={language}/></>}
     {tab==='enroll'&&<><EnrollRequestPanel schoolId={schoolId} language={language} onSent={()=>setRevision(v=>v+1)}/><MyRequestsPanel schoolId={schoolId} language={language} revision={revision}/></>}
     {tab==='people'&&<SchoolPeoplePanel schoolId={schoolId} language={language} mode="request" onChanged={()=>setRevision(v=>v+1)}/>}
     {tab==='classes'&&<><Suspense fallback={<LoadingBlock language={language}/>}><ClassSetup schoolId={schoolId} language={language}/></Suspense>
      <details className="panel admin-more class-more"><summary><b>{text('School list and passwords','Список школы и пароли','Maktab ro‘yxati va parollar')}</b></summary><ServerSchoolOverview school={school} user={user} language={language}/></details></>}
     {tab==='books'&&<Suspense fallback={<LoadingBlock language={language}/>}><SchoolBooks schoolId={schoolId} language={language} manage/></Suspense>}
     {tab==='calendar'&&<SchoolCalendarPanel schoolId={schoolId} language={language}/>}
    </div>
   :school.status==='loading'?<LoadingBlock language={language}/>
   :<div className="notice" style={{marginTop:16}}><Info/><span>{school.status==='unavailable'?text('School records cannot be reached right now.','Данные школы сейчас недоступны.','Maktab ma’lumotlari hozir mavjud emas.'):text('This account is not linked to a school yet. Ask the platform administrator to add you.','Аккаунт ещё не привязан к школе. Попросите администратора платформы добавить вас.','Hisob hali maktabga biriktirilmagan. Platforma administratoridan so‘rang.')}</span></div>}</>;
}

type AdminTab='overview'|'schools'|'create'|'requests';
function AdminPage({role,language}:{role:User['role'];language:Lang}){
 // A school opened from the overview on the home page comes in the address: /admin?school=…&name=…
 const asked=typeof window!=='undefined'?new URLSearchParams(window.location.search):null;
 const [setup,setSetup]=useState<{id:string;name:string}|null>(()=>asked?.get('school')?{id:asked.get('school')!,name:asked.get('name')??''}:null);
 const [schoolsRevision,setSchoolsRevision]=useState(0);
 const [peopleOpen,setPeopleOpen]=useState(false);
 const peopleRef=useRef<HTMLDetailsElement>(null);
 const text=(en:string,ru:string,uz:string)=>language==='Русский'?ru:language==='Uzbek'?uz:en;
 const [savedTab,setTab]=useSavedState<AdminTab>('admin-tab','overview');
 useEffect(()=>{if(asked?.get('school'))setTab('schools');else if(asked?.get('new'))setTab('create')},[]);// eslint-disable-line react-hooks/exhaustive-deps
 const tabs:Array<[AdminTab,string,ReactNode]>=[
  ['overview',text('Overview','Обзор','Umumiy'),<LayoutDashboard size={20}/>],
  ['create',text('New school','Новая школа','Yangi maktab'),<Plus size={20}/>],
  ['schools',text('Schools','Школы','Maktablar'),<School size={20}/>],
  ['requests',text('Requests','Заявки','Arizalar'),<ClipboardCheck size={20}/>],
 ];
 const tab:AdminTab=tabs.some(([key])=>key===savedTab)?savedTab:'overview';
 const swipe=useSwipeTabs<AdminTab>(tabs.map(([key])=>key),tab,setTab);
 const openSchool=(school:{id:string;name:string})=>{setSetup(school);setPeopleOpen(false);setTab('schools');window.scrollTo({top:0,behavior:'smooth'})};
 const closeSchool=()=>{setSetup(null);setSchoolsRevision(v=>v+1)};
 const showPeople=()=>{setPeopleOpen(true);window.setTimeout(()=>peopleRef.current?.scrollIntoView({behavior:'smooth',block:'start'}),60)};
 useEffect(()=>{window.scrollTo({top:0})},[tab,setup?.id]);
 void role;
 return <><PageHeading eyebrow="EDUVERSE" title={tab==='schools'&&setup?setup.name||text('School','Школа','Maktab'):tabs.find(([key])=>key===tab)?.[1]??''} subtitle=""/>
  <GlassTabs className="cabinet-glass-tabs" ariaLabel="EDUVERSE" activeKey={tab} progress={swipe.progress} onSelect={key=>swipe.select(key as AdminTab)} items={tabs.map(([key,label,icon])=>({key,label,icon}))}/>
  <div className={`page-stack cabinet-pane ${swipe.slideClass}`} key={tab} {...swipe.handlers} style={swipe.style}>
   {tab==='overview'&&<OwnerOverview language={language} onOpenSchool={openSchool} onNewSchool={()=>setTab('create')}/>}
   {tab==='requests'&&<OwnerRequestsPanel language={language}/>}
   {tab==='create'&&<Suspense fallback={<LoadingBlock language={language}/>}><OwnerSchoolWizard key={`create-${schoolsRevision}`} school={null} language={language} onCreated={school=>{setSchoolsRevision(v=>v+1);openSchool(school)}}/></Suspense>}
   {tab==='schools'&&!setup&&<ServerAdminSchoolsPanel key={schoolsRevision} language={language} part="list" onSelect={openSchool}/>}
   {tab==='schools'&&setup&&<div className="admin-school-setup">
     <div className="row-between admin-school-setup-head"><button className="btn small" onClick={closeSchool}><ArrowLeft size={14}/>{text('All schools','Все школы','Barcha maktablar')}</button></div>
     <Suspense fallback={<LoadingBlock language={language}/>}><OwnerSchoolWizard key={`wizard-${setup.id}`} school={setup} language={language} onCreated={openSchool} onPeople={showPeople}/></Suspense>
     <SchoolSetupPath key={`path-${setup.id}`} schoolId={setup.id} language={language} readOnly/>
     <details ref={peopleRef} className="panel admin-more" open={peopleOpen} onToggle={event=>setPeopleOpen((event.currentTarget as HTMLDetailsElement).open)}><summary><b>{text('People of the school','Люди школы','Maktab odamlari')}</b></summary>{peopleOpen&&<SchoolPeoplePanel key={setup.id} schoolId={setup.id} language={language} mode="owner"/>}</details>
     <details className="panel admin-more"><summary><b>{text('Whole school from one list (Excel, Word)','Вся школа одним списком (Excel, Word)','Butun maktab bitta ro‘yxatdan (Excel, Word)')}</b></summary><SchoolImport key={`import-${setup.id}`} schoolId={setup.id} schoolName={setup.name} language={language}/></details>
     <details className="panel admin-more"><summary><b>{text('Show a lesson (test mode)','Показ урока (тестовый режим)','Darsni ko‘rsatish (sinov rejimi)')}</b></summary><TestModeToggle key={`test-${setup.id}`} schoolId={setup.id} language={language}/></details>
     <details className="panel admin-more"><summary><b>{text('Switch off or delete the school','Отключить или удалить школу','Maktabni o‘chirish yoki yo‘q qilish')}</b></summary><SchoolAccessPanel key={`access-${setup.id}`} schoolId={setup.id} language={language} onDeleted={()=>{setSetup(null);setSchoolsRevision(v=>v+1);setTab('overview')}}/></details>
     <details className="panel admin-more"><summary><b>{text('History','История','Tarix')}</b></summary><AuditPanel key={`audit-${setup.id}`} schoolId={setup.id} language={language}/></details>
    </div>}
  </div></>;
}

function NotFound({language,goHome}:{language:Lang;goHome:()=>void}){return <div className="empty-state"><span className="empty-icon"><Search/></span><h2>{language==='Uzbek'?'Sahifa topilmadi':language==='Русский'?'Страница не найдена':'Page not found'}</h2><p>{language==='Uzbek'?'Menyudan bo‘limni tanlang.':language==='Русский'?'Выберите раздел в меню.':'Choose a section from the menu.'}</p><button className="btn primary" onClick={goHome}><Home size={16}/>{language==='Uzbek'?'Bosh sahifa':language==='Русский'?'На главную':'Home'}</button></div>}

export default App;



/** True while a lesson room is open for the pupil's class (checked every 30 seconds). */
function useOpenRoom(enabled:boolean){
 const [open,setOpen]=useState(false);
 useEffect(()=>{
  if(!enabled){setOpen(false);return}
  let alive=true;
  const check=()=>{void customFetch<{rooms:Array<{status:string}>}>('/api/rooms',{method:'GET'}).then(data=>{if(alive)setOpen(data.rooms.some(room=>room.status==='open'))}).catch(()=>undefined)};
  check();
  const timer=window.setInterval(()=>{if(document.visibilityState==='visible')check()},30_000);
  return()=>{alive=false;window.clearInterval(timer)};
 },[enabled]);
 return open;
}
