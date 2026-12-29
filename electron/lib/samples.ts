import type { Meeting } from '../../shared/types';

export interface SampleSplit {
  kept: Meeting[];
  removed: Meeting[];
}

/**
 * Demo records (flagged isSample) are only produced by the development
 * screenshot script. A normal launch never shows them: they are separated
 * from real meeting data before the app builds its in-memory list.
 */
export function splitSampleMeetings(meetings: Meeting[]): SampleSplit {
  return {
    kept: meetings.filter((meeting) => meeting.isSample !== true),
    removed: meetings.filter((meeting) => meeting.isSample === true)
  };
}

/** Meetings the UI is allowed to see. Demo records only appear in dev screenshot runs. */
export function visibleMeetings(meetings: Meeting[], keepSamples: boolean): Meeting[] {
  return keepSamples ? [...meetings] : meetings.filter((meeting) => meeting.isSample !== true);
}
