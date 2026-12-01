/**
 * Checks whether a timestamp falls within configured working hours ("HH:MM" - "HH:MM")
 * in the business's local timezone (defaults to Asia/Kolkata, UTC+5:30).
 */
export function isWithinWorkingHours(
  date: Date,
  startHHMM: string,
  endHHMM: string,
  utcOffsetMinutes = 330,
): boolean {
  const localMs = date.getTime() + utcOffsetMinutes * 60 * 1000;
  const local = new Date(localMs);
  const currentMinutes = local.getUTCHours() * 60 + local.getUTCMinutes();

  const [sh, sm] = startHHMM.split(':').map(Number);
  const [eh, em] = endHHMM.split(':').map(Number);
  const startMinutes = sh * 60 + sm;
  const endMinutes = eh * 60 + em;

  if (endMinutes >= startMinutes) {
    return currentMinutes >= startMinutes && currentMinutes <= endMinutes;
  }
  return currentMinutes >= startMinutes || currentMinutes <= endMinutes;
}

/**
 * Determines whether a check-in timestamp is LATE (more than 15 minutes past startHHMM).
 */
export function isCheckInLate(
  checkInAt: Date,
  startHHMM: string,
  graceMinutes = 15,
  utcOffsetMinutes = 330,
): boolean {
  const localMs = checkInAt.getTime() + utcOffsetMinutes * 60 * 1000;
  const local = new Date(localMs);
  const currentMinutes = local.getUTCHours() * 60 + local.getUTCMinutes();

  const [sh, sm] = startHHMM.split(':').map(Number);
  const cutoffMinutes = sh * 60 + sm + graceMinutes;
  return currentMinutes > cutoffMinutes;
}
