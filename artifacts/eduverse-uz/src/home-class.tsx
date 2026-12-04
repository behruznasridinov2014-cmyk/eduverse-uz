import { useEffect, useState } from 'react';
import { customFetch } from '@workspace/api-client-react';
import { ArrowRight, Ban, UserCheck, Users } from 'lucide-react';
import type { AppLanguage } from './localization';

/*
 * «Мой класс» on the class teacher's overview: who is absent today, how many parents are
 * connected, one button to the class. Shown only when the teacher leads a class.
 * Data: GET /api/me/homeroom (the same list as «Кабинет учителя → Мой класс»).
 */
const t = (language: AppLanguage, uz: string, ru: string, en: string) => (language === 'Русский' ? ru : language === 'English' ? en : uz);
type Pupil = { id: string; name: string; parents: unknown[] };
type Absence = { studentId: string; date: string; status: 'absent' | 'excused' };
type HomeClass = { id: string; name: string; pupils: Pupil[]; absences: Absence[] };
const todayIso = () => new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);
const shortName = (name: string) => name.split(' ').slice(0, 2).join(' ');

export function HomeClassCard({ language, onOpen }: { language: AppLanguage; onOpen: (path: string) => void }) {
  const [classes, setClasses] = useState<HomeClass[] | null>(null);
  useEffect(() => {
    let alive = true;
    void customFetch<{ classes: HomeClass[] }>('/api/me/homeroom', { method: 'GET' })
      .then((data) => { if (alive) setClasses(data.classes); })
      .catch(() => { if (alive) setClasses([]); });
    return () => { alive = false; };
  }, []);
  if (!classes || classes.length === 0) return null;
  const open = () => {
    try { localStorage.setItem('eduverse:teacher-tab', JSON.stringify('class')); } catch { /* storage may be blocked */ }
    onOpen('/teacher');
  };
  const today = todayIso();
  return (
    <>
      {classes.map((klass) => {
        const absentIds = [...new Set(klass.absences.filter((item) => item.date === today).map((item) => item.studentId))];
        const absent = klass.pupils.filter((pupil) => absentIds.includes(pupil.id));
        const withParents = klass.pupils.filter((pupil) => pupil.parents.length > 0).length;
        const allParents = withParents === klass.pupils.length;
        return (
          <section key={klass.id} className="panel home-class" aria-label={t(language, `Mening sinfim ${klass.name}`, `Мой класс ${klass.name}`, `My class ${klass.name}`)}>
            <div className="home-class-head">
              <span className="home-class-icon"><Users size={18} /></span>
              <div>
                <h2>{t(language, `Mening sinfim · ${klass.name}`, `Мой класс · ${klass.name}`, `My class · ${klass.name}`)}</h2>
                <p>{t(language, 'Siz sinf rahbarisiz', 'Вы классный руководитель', 'You are the class teacher')} · {klass.pupils.length} {t(language, 'o‘quvchi', 'учеников', 'pupils')}</p>
              </div>
              <button type="button" className="btn small primary" onClick={open}>{t(language, 'Sinfni ochish', 'Открыть класс', 'Open class')} <ArrowRight size={14} /></button>
            </div>
            <div className="home-class-facts">
              <button type="button" className={`home-class-fact ${absent.length ? 'warn' : 'good'}`} onClick={open}>
                <Ban size={16} />
                <span>
                  <b>{absent.length ? t(language, `Bugun yo‘q: ${absent.length}`, `Сегодня нет: ${absent.length}`, `Absent today: ${absent.length}`) : t(language, 'Bugun hamma darsda', 'Сегодня все на месте', 'Everyone is here today')}</b>
                  {absent.length > 0 && <small>{absent.slice(0, 4).map((pupil) => shortName(pupil.name)).join(', ')}{absent.length > 4 ? ` +${absent.length - 4}` : ''}</small>}
                </span>
              </button>
              <button type="button" className={`home-class-fact ${allParents ? 'good' : 'warn'}`} onClick={open}>
                <UserCheck size={16} />
                <span>
                  <b>{t(language, `Ota-onalar: ${withParents}/${klass.pupils.length}`, `Родители подключены: ${withParents}/${klass.pupils.length}`, `Parents connected: ${withParents}/${klass.pupils.length}`)}</b>
                  <small>{allParents ? t(language, 'Hammasi ulangan', 'Все подключены', 'All connected') : t(language, 'Qolganlariga login bering', 'Выдайте логины остальным', 'Give logins to the rest')}</small>
                </span>
              </button>
            </div>
          </section>
        );
      })}
    </>
  );
}
