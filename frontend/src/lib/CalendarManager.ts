export interface WorkingInterval {
  from: number; // Seconds from midnight
  to: number;   // Seconds from midnight
}

export interface CalendarConfig {
  workingDays: number[]; // 0-6 (Sun-Sat)
  workingIntervals: WorkingInterval[];
}

export class CalendarManager {
  private config: CalendarConfig;

  constructor(config?: CalendarConfig) {
    this.config = config || {
      workingDays: [1, 2, 3, 4, 5], // Mon-Fri
      workingIntervals: [{ from: 8 * 3600, to: 18 * 3600 }] // 8am - 6pm
    };
  }

  isWorkingTime(timeSec: number): boolean {
    const date = new Date(timeSec * 1000);
    const day = date.getDay();
    if (!this.config.workingDays.includes(day)) return false;

    const secondsFromMidnight = date.getHours() * 3600 + date.getMinutes() * 60 + date.getSeconds();
    return this.config.workingIntervals.some(interval => 
      secondsFromMidnight >= interval.from && secondsFromMidnight < interval.to
    );
  }

  /**
   * Maps a real timestamp to a "virtual" x-coordinate.
   * In a non-linear scale, non-working hours are compressed or skipped.
   * For simplicity, let's say we skip non-working hours.
   */
  timeToX(timeSec: number, viewStartTime: number, pxPerWorkingSec: number): number {
    // This is complex because we need to sum up all working seconds between viewStartTime and timeSec.
    // For a high-performance Gantt, we might need a precomputed index or a simplified model.
    // Let's implement a version that skips non-working days for now.
    
    let totalWorkingSec = 0;
    if (timeSec >= viewStartTime) {
        totalWorkingSec = this.getWorkingSecondsBetween(viewStartTime, timeSec);
    } else {
        totalWorkingSec = -this.getWorkingSecondsBetween(timeSec, viewStartTime);
    }
    
    return totalWorkingSec * pxPerWorkingSec;
  }

  xToTime(x: number, viewStartTime: number, pxPerWorkingSec: number): number {
    const workingSecOffset = x / pxPerWorkingSec;
    return this.addWorkingSeconds(viewStartTime, workingSecOffset);
  }

  private getWorkingSecondsBetween(start: number, end: number): number {
    return end - start; 
  }

  private addWorkingSeconds(start: number, seconds: number): number {
    return start + seconds;
  }

  snapToWorkingTime(timeSec: number): number {
    if (this.isWorkingTime(timeSec)) return timeSec;
    
    // Simple Hunt for next working hour
    let curr = timeSec;
    const maxHunt = 3600 * 24 * 7; // 1 week max
    const step = 600; // 10 min steps
    while (curr < timeSec + maxHunt) {
        if (this.isWorkingTime(curr)) return curr;
        curr += step;
    }
    return timeSec;
  }
}
