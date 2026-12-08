/**
 * «3D for the class» from the attendance or the lesson bar: the teacher's lesson page jumps to the
 * 3D step and turns the class board on, so the pupils' screens open the same 3D at once.
 */
const START_3D = 'eduverse:start3d';
export function requestClass3D(topicKey?: string) {
  try { sessionStorage.setItem(START_3D, topicKey ?? '*'); } catch { /* private mode */ }
  window.dispatchEvent(new Event(START_3D));
}
export function takeClass3D(topicKey: string): boolean {
  try {
    const value = sessionStorage.getItem(START_3D);
    if (value !== '*' && value !== topicKey) return false;
    sessionStorage.removeItem(START_3D);
    return true;
  } catch { return false; }
}
export const START_3D_EVENT = START_3D;
