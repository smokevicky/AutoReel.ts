import fs from 'fs';
import path from 'path';

export interface ScheduleConfig {
  timezone: string;
  channelHandle: string;
  channelId: string;
  targetAudience: string;
  publishBufferMinutes: number;
  slotsByDay: Record<string, string[]>;
}

const DAY_NAMES = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
];

export function loadScheduleConfig(): ScheduleConfig {
  const schedulePath = path.resolve(__dirname, '../../schedule.json');
  if (!fs.existsSync(schedulePath)) {
    throw new Error(`schedule.json not found at ${schedulePath}`);
  }
  return JSON.parse(fs.readFileSync(schedulePath, 'utf8')) as ScheduleConfig;
}

/**
 * Computes the next upcoming scheduled publish time (ISO-8601 UTC string)
 * based on schedule.json in Asia/Kolkata (UTC+05:30).
 */
export function getNextPublishSlotIso(
  config: Pick<ScheduleConfig, 'slotsByDay'>,
  now = new Date()
): {
  publishAtIso: string;
  displayIst: string;
  dayName: string;
  slotTime: string;
} {
  // Convert current UTC time to IST (+05:30)
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const nowIst = new Date(now.getTime() + istOffsetMs);

  // Search today and up to 7 days ahead for the next future slot
  for (let dayOffset = 0; dayOffset <= 7; dayOffset++) {
    const candidateIst = new Date(nowIst.getTime() + dayOffset * 24 * 60 * 60 * 1000);
    const dayName = DAY_NAMES[candidateIst.getUTCDay()];
    const slots = config.slotsByDay[dayName] || [];

    for (const slot of slots) {
      const [hh, mm] = slot.split(':').map(Number);
      const slotIst = new Date(Date.UTC(
        candidateIst.getUTCFullYear(),
        candidateIst.getUTCMonth(),
        candidateIst.getUTCDate(),
        hh,
        mm,
        0,
        0
      ));
      const slotUtc = new Date(slotIst.getTime() - istOffsetMs);

      // Require at least 5 minutes in the future so YouTube accepts publishAt
      if (slotUtc.getTime() > now.getTime() + 5 * 60 * 1000) {
        const yyyy = slotIst.getUTCFullYear();
        const mon = String(slotIst.getUTCMonth() + 1).padStart(2, '0');
        const dd = String(slotIst.getUTCDate()).padStart(2, '0');
        return {
          publishAtIso: slotUtc.toISOString(),
          displayIst: `${yyyy}-${mon}-${dd} ${slot} IST (${dayName})`,
          dayName,
          slotTime: slot,
        };
      }
    }
  }

  throw new Error('No valid upcoming slots found in schedule.json');
}
