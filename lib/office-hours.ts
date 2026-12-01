import { dowOf, localFromMs, studioTz } from "./studio/time";

// Office hours, in studio time: Monday to Friday, 9 AM to 5 PM. Live chat is answered in these hours; messages sent at other times
// are still delivered to the team's inbox and answered by email.
export const OFFICE = { days: [1, 2, 3, 4, 5], startHour: 9, endHour: 17 };

export function officeOpen(now = Date.now()): boolean {
  const local = localFromMs(now); // "YYYY-MM-DD HH:MM:SS" on the studio's clock
  const h = Number(local.slice(11, 13));
  return OFFICE.days.includes(dowOf(local.slice(0, 10))) && h >= OFFICE.startHour && h < OFFICE.endHour;
}

export const officeHoursText = () => `Monday to Friday, 9 AM to 5 PM (${studioTz().replace("America/", "").replace("_", " ")} time)`;
