import { useState } from 'react';
import { ArrowRight, Check, Compass, X } from 'lucide-react';

/*
 * «Nimadan boshlash» — a short card on the home page: what this person is expected to do,
 * 3–4 steps, each opens its page. A tapped step is ticked (kept in this browser only),
 * the card hides itself when every step is done or when the person closes it.
 */

type Lang = 'Uzbek' | 'Русский' | 'English';
type Step = { path: string; title: [string, string, string]; hint: [string, string, string] };
type Guide = { need: [string, string, string]; steps: Step[] };

const step = (path: string, title: [string, string, string], hint: [string, string, string]): Step => ({ path, title, hint });

const GUIDES: Record<string, Guide> = {
  teacher: {
    need: ['Sizdan: har darsda davomat, mavzuni tushuntirish va uy vazifasini tekshirish.', 'От вас: на каждом уроке давомат, объяснение темы и проверка домашки.', 'From you: attendance each lesson, explain the topic, check homework.'],
    steps: [
      step('/attendance', ['Davomatni belgilang', 'Отметьте давомат', 'Mark attendance'], ['Kim keldi, kim kechikdi — bir bosishda.', 'Кто пришёл, кто опоздал — в одно касание.', 'Who came and who is late, in one tap.']),
      step('/course', ['Darsni oching', 'Откройте урок', 'Open the lesson'], ['Tushuntiring (ekranda ko‘rsatish), keyin 3D, sinf testi va uy vazifasi.', 'Объясните тему (показ на экране), потом 3D классу, тест и домашка.', 'Explain (show on the screen), then 3D, class test and homework.']),
      step('/check', ['Uy vazifasini tekshiring', 'Проверьте домашку', 'Check homework'], ['Baho qo‘ying — o‘quvchi va ota-ona darhol ko‘radi.', 'Поставьте оценку — ученик и родитель увидят сразу.', 'Give a mark; the pupil and parent see it at once.']),
      step('/messages', ['Ota-onalarga yozing', 'Напишите родителям', 'Write to parents'], ['Savol bo‘lsa, shu yerda yozishasiz.', 'Если есть вопрос — переписка здесь.', 'Questions go here.']),
      step('/teacher', ['Sinf rahbarimisiz? Ota-onalarni ulang', 'Классный руководитель? Подключите родителей', 'Class teacher? Connect the parents'], ['«Mening sinfim» → ota-onani qo‘shing va login bering.', '«Мой класс» → добавьте родителей и выдайте логины.', '«My class» → add parents and give them logins.']),
    ],
  },
  student: {
    need: ['Sizdan: o‘qituvchini tinglash, 3D ni ko‘rish, testni yechish va uy vazifasini bajarish.', 'От тебя: слушать учителя, смотреть 3D, решать тест и делать домашку.', 'From you: listen to the teacher, look at the 3D, do the test and the homework.'],
    steps: [
      step('/course', ['Bugungi darsni oching', 'Открой урок', 'Open today’s lesson'], ['Yuqorida dars mavzusi. O‘qituvchini tinglang, keyin 3D → Test → Uy vazifasi.', 'Сверху тема урока. Слушай учителя, потом 3D → Тест → Домашка.', 'The lesson topic is on top. Listen to the teacher, then 3D → Test → Homework.']),
      step('/classes', ['Uy vazifasini topshiring', 'Сдай домашку', 'Hand in homework'], ['Javobni yozing yoki daftarni suratga oling.', 'Напиши ответ или сфотографируй тетрадь.', 'Type the answer or take a photo of the notebook.']),
      step('/trainer', ['Trenajyorda mashq qiling', 'Потренируйся', 'Practise'], ['Qisqa testlar — mavzu esda qoladi.', 'Короткие тесты — тема запомнится.', 'Short tests help you remember.']),
      step('/grades', ['Baholaringizni ko‘ring', 'Посмотри оценки', 'See your marks'], ['Har bir fan bo‘yicha o‘rtacha baho.', 'Средняя оценка по каждому предмету.', 'Average mark for every subject.']),
    ],
  },
  parent: {
    need: ['Sizdan: farzandingiz baholari va davomatini kuzatish.', 'От вас: следить за оценками и посещаемостью ребёнка.', 'From you: follow your child’s marks and attendance.'],
    steps: [
      step('/parent', ['Farzandingiz natijalari', 'Успехи ребёнка', 'Your child’s results'], ['Baholar, davomat va uy vazifalari bir joyda.', 'Оценки, давомат и домашка в одном месте.', 'Marks, attendance and homework in one place.']),
      step('/schedule', ['Dars jadvali', 'Расписание', 'Timetable'], ['Bugun va hafta bo‘yicha darslar.', 'Уроки на сегодня и на неделю.', 'Lessons for today and the week.']),
      step('/messages', ['O‘qituvchiga yozing', 'Напишите учителю', 'Write to a teacher'], ['Savollaringizni shu yerda bering.', 'Задавайте вопросы здесь.', 'Ask your questions here.']),
      step('/profile', ['Telegramni ulang', 'Подключите Telegram', 'Connect Telegram'], ['Baho va davomat xabari telefoningizga keladi.', 'Оценки и давомат будут приходить на телефон.', 'Marks and attendance come to your phone.']),
    ],
  },
  school_director: {
    need: ['Sizdan: sinflarni yaratish, loginlarni tarqatish va jadvalni to‘ldirish. Qolganini o‘qituvchilar qiladi.', 'От вас: создать классы, раздать логины и заполнить расписание. Остальное делают учителя.', 'From you: create the classes, hand out logins, fill in the timetable. Teachers do the rest.'],
    steps: [
      step('/school?tab=classes', ['Sinflarni yarating', 'Создайте классы', 'Create the classes'], ['Sinf va til → sinf rahbari → o‘quvchilar → fan o‘qituvchilari. Yordamchi qadam-baqadam olib boradi.', 'Класс и язык → кл. руководитель → ученики → учителя по предметам. Мастер ведёт по шагам.', 'Class and language → class teacher → pupils → subject teachers, step by step.']),
      step('/school?tab=classes', ['Loginlarni chop eting', 'Распечатайте логины', 'Print the logins'], ['Oxirgi qadamda «Loginlarni chop etish» — har biriga qog‘ozcha.', 'На последнем шаге «Распечатать логины» — каждому листочек.', 'On the last step, «Print logins» gives each person a slip.']),
      step('/schedule', ['Dars jadvalini to‘ldiring', 'Заполните расписание', 'Fill in the timetable'], ['O‘qituvchilar darslarini shu yerdan ko‘radi.', 'Учителя видят свои уроки отсюда.', 'Teachers see their lessons from here.']),
      step('/analytics', ['Natijalarni kuzating', 'Следите за результатами', 'Follow the results'], ['Davomat va baholar sinflar bo‘yicha.', 'Давомат и оценки по классам.', 'Attendance and marks by class.']),
    ],
  },
  school_admin: {
    need: ['Sizdan: jadval, almashtirishlar va yangi o‘quvchilar.', 'От вас: расписание, замены и новые ученики.', 'From you: timetable, substitutions and new pupils.'],
    steps: [
      step('/schedule', ['Dars jadvali', 'Расписание', 'Timetable'], ['Darslar va qo‘ng‘iroqlar.', 'Уроки и звонки.', 'Lessons and bells.']),
      step('/changes', ['Almashtirishlar', 'Замены', 'Substitutions'], ['O‘qituvchi kelmasa — kim almashtiradi.', 'Если учитель не пришёл — кто заменит.', 'Who covers an absent teacher.']),
      step('/school?tab=add', ['O‘quvchi qo‘shing', 'Добавьте учеников', 'Add pupils'], ['«Qo‘shish» → «Ro‘yxat», keyin loginlarni chop eting.', '«Добавить» → «Списком», потом распечатайте логины.', '«Add» → «A list», then print the logins.']),
      step('/analytics', ['Natijalar', 'Результаты', 'Results'], ['Davomat va baholar sinflar bo‘yicha.', 'Давомат и оценки по классам.', 'Attendance and marks by class.']),
    ],
  },
  platform_superadmin: {
    need: ['Siz maktab va direktorni yaratasiz, qolganini maktab o‘zi qiladi.', 'Вы создаёте школу и директора, остальное школа делает сама.', 'You create the school and its director; the school does the rest.'],
    steps: [
      step('/admin?new=1', ['Maktab yarating', 'Создайте школу', 'Create a school'], ['«Yangi maktab» — nomi va hudud.', '«Новая школа» — название и регион.', '«New school»: name and region.']),
      step('/admin?new=1', ['Direktorni qo‘shing', 'Добавьте директора', 'Add the director'], ['Keyingi qadamda: F.I.Sh. va telefon, login darhol chiqadi.', 'Следующий шаг: ФИО и телефон, логин появится сразу.', 'Next step: name and phone; the login appears at once.']),
      step('/admin?new=1', ['Loginni direktorga bering', 'Отдайте логин директору', 'Give the director the login'], ['Qolganini (sinflar, o‘quvchilar, kurator) direktor o‘zi qiladi.', 'Остальное (классы, ученики, куратор) директор сделает сам.', 'The director does the rest (classes, pupils, class teacher).']),
    ],
  },
};

const idx = (language: Lang) => (language === 'Русский' ? 1 : language === 'English' ? 2 : 0);

export function HomeGuide({ userId, role, language, onOpen }: { userId: string; role: string; language: Lang; onOpen: (path: string) => void }) {
  const guide = GUIDES[role];
  const key = `eduverse-guide-${userId}`;
  const [state, setState] = useState<{ done: number[]; hidden: boolean }>(() => {
    try { const saved = JSON.parse(localStorage.getItem(key) ?? 'null'); if (saved && Array.isArray(saved.done)) return { done: saved.done, hidden: Boolean(saved.hidden) }; } catch { /* storage may be blocked */ }
    return { done: [], hidden: false };
  });
  if (!guide || state.hidden || state.done.length >= guide.steps.length) return null;
  const i = idx(language);
  const save = (next: { done: number[]; hidden: boolean }) => {
    setState(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* ignore */ }
  };
  const open = (n: number) => {
    save({ ...state, done: state.done.includes(n) ? state.done : [...state.done, n] });
    onOpen(guide.steps[n].path);
  };
  return (
    <section className="panel home-guide" aria-label={['Nimadan boshlash', 'С чего начать', 'Where to start'][i]}>
      <div className="home-guide-head">
        <span className="home-guide-icon"><Compass size={18} /></span>
        <div>
          <h2>{['Nimadan boshlash', 'С чего начать', 'Where to start'][i]} <span className="tag">{state.done.length}/{guide.steps.length}</span></h2>
          <p>{guide.need[i]}</p>
        </div>
        <button type="button" className="home-guide-close" aria-label={['Yashirish', 'Скрыть', 'Hide'][i]} title={['Yashirish', 'Скрыть', 'Hide'][i]} onClick={() => save({ ...state, hidden: true })}><X size={16} /></button>
      </div>
      <ol className="home-guide-steps">
        {guide.steps.map((s, n) => {
          const done = state.done.includes(n);
          return (
            <li key={n}>
              <button type="button" className={done ? 'done' : ''} onClick={() => open(n)}>
                <span className="home-guide-num">{done ? <Check size={14} /> : n + 1}</span>
                <span className="home-guide-text"><b>{s.title[i]}</b><small>{s.hint[i]}</small></span>
                <ArrowRight size={16} className="home-guide-go" />
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
