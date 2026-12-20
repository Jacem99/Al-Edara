/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Local calendar date & wall-clock time utilities for HR attendance & payroll.
 * Avoids UTC conversion (toISOString) so attendance dates never shift across days
 * due to device timezone offsets.
 */

const LOCAL_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const LOCAL_TIME_REGEX = /^(\d{2}):(\d{2})$/;
const PAYROLL_MONTH_REGEX = /^(\d{4})-(\d{2})$/;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Returns local calendar date as YYYY-MM-DD (never UTC).
 */
export function formatLocalDate(date: Date = new Date()): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/**
 * Returns local 24-hour wall-clock time as HH:MM (never UTC).
 */
export function formatLocalTime(date: Date = new Date()): string {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/**
 * Returns local naive timestamp as YYYY-MM-DDTHH:MM:SS without a Z/UTC suffix.
 */
export function formatLocalDateTime(date: Date = new Date()): string {
  return `${formatLocalDate(date)}T${formatLocalTime(date)}:${pad2(date.getSeconds())}`;
}

/**
 * Returns local payroll month key as YYYY-MM.
 */
export function formatLocalPayrollMonth(date: Date = new Date()): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}`;
}

/**
 * Strictly validates a local calendar date string (YYYY-MM-DD) including leap years.
 */
export function isValidLocalDate(value: string): boolean {
  const match = LOCAL_DATE_REGEX.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const probe = new Date(year, month - 1, day);
  return (
    probe.getFullYear() === year &&
    probe.getMonth() === month - 1 &&
    probe.getDate() === day
  );
}

/**
 * Strictly validates a 24-hour wall-clock time string (HH:MM, 00:00..23:59).
 */
export function isValidLocalTime(value: string): boolean {
  const match = LOCAL_TIME_REGEX.exec(value);
  if (!match) return false;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  return hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59;
}

/**
 * Strictly validates a payroll month key (YYYY-MM, 01..12).
 */
export function isValidPayrollMonth(value: string): boolean {
  const match = PAYROLL_MONTH_REGEX.exec(value);
  if (!match) return false;
  const month = Number(match[2]);
  return month >= 1 && month <= 12;
}

/**
 * Returns true if the given local date (YYYY-MM-DD) is strictly after today's local date.
 * Used to ensure future days are never counted as absent.
 */
export function isFutureLocalDate(workDate: string, todayLocal: string = formatLocalDate()): boolean {
  return isValidLocalDate(workDate) && workDate > todayLocal;
}
