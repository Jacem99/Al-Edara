export interface SenderDepartmentInfo {
  isAdmin: boolean;
  departmentName: string;
  memberName: string;
  phone?: string;
}

type PickerRequestHandler = (req: {
  phone: string;
  message: string;
  targetWindowName: string;
}) => void;

let activeSessionSender: SenderDepartmentInfo | null = null;
let pinnedAdminOverrideSender: SenderDepartmentInfo | null = null;
let pickerRequestHandler: PickerRequestHandler | null = null;

export function setActiveSessionSender(sender: SenderDepartmentInfo | null) {
  activeSessionSender = sender;
  // Clear any admin-pinned override whenever switching department sessions
  if (!sender || !sender.isAdmin) {
    pinnedAdminOverrideSender = null;
  }
}

export function getActiveSessionSender(): SenderDepartmentInfo | null {
  return activeSessionSender;
}

export function setPinnedAdminOverrideSender(sender: SenderDepartmentInfo | null) {
  pinnedAdminOverrideSender = sender;
}

export function getPinnedAdminOverrideSender(): SenderDepartmentInfo | null {
  return pinnedAdminOverrideSender;
}

export function getEffectiveSenderDepartment(): SenderDepartmentInfo | null {
  if (activeSessionSender && !activeSessionSender.isAdmin) {
    return activeSessionSender;
  }
  if (pinnedAdminOverrideSender) {
    return pinnedAdminOverrideSender;
  }
  return activeSessionSender;
}

export function registerWhatsAppPickerHandler(handler: PickerRequestHandler | null) {
  pickerRequestHandler = handler;
}

export function getWhatsAppPickerHandler(): PickerRequestHandler | null {
  return pickerRequestHandler;
}

/**
 * Formats a raw department name cleanly without duplicating "قسم" / "فريق".
 */
export function formatDepartmentLabel(departmentName: string): string {
  const clean = (departmentName || '').trim();
  if (!clean) return 'القسم المختص';
  if (/^(قسم|فريق|إدارة)\s/.test(clean) || clean === 'فريق العمل') {
    return clean;
  }
  return `قسم ${clean}`;
}

/**
 * Builds the standardized closing signature for a sender department with the assigned person's name.
 */
export function buildDepartmentClosing(sender: SenderDepartmentInfo): string {
  if (sender.isAdmin) {
    return `مع تحيات: ${sender.memberName || sender.departmentName}`;
  }
  const deptLabel = formatDepartmentLabel(sender.departmentName);
  const memberName = (sender.memberName || '').trim();
  return memberName ? `مع تحيات: ${deptLabel} - ${memberName}` : `مع تحيات: ${deptLabel}`;
}

/**
 * Ensures any WhatsApp message ends cleanly with the active/selected department + member name
 * and appends the department inquiry contact line at the very end.
 */
export function applySenderDepartmentSignature(
  rawMessage: string,
  senderOverride?: SenderDepartmentInfo | null
): string {
  const sender = senderOverride !== undefined ? senderOverride : getEffectiveSenderDepartment();
  if (!sender || sender.isAdmin) {
    return rawMessage;
  }

  const deptLabel = formatDepartmentLabel(sender.departmentName);
  const memberName = (sender.memberName || '').trim();
  const signatureTitle = memberName ? `${deptLabel} - ${memberName}` : deptLabel;
  const closingLine = `مع تحيات: ${signatureTitle}`;
  const deptPhone = (sender.phone || '').trim();
  const inquiryLine = deptPhone ? `لأي استفسار تواصل مع الرقم : ${deptPhone}` : '';

  let text = (rawMessage || '').trim();

  // Replace opening "معكم مستر ..." or previous department opening if present
  text = text.replace(
    /معكم\s+(?:مستر\s+[^\n-]+|(?:قسم|فريق|إدارة)\s+[^\n-]+(?:\s*-\s*[^\n-]+)?|[^\n-]+ - فريق العمل)(?=\s*-|\n|$)/g,
    `معكم ${signatureTitle}`
  );

  // Replace "- مستر ..." in center greetings if present
  text = text.replace(
    /(تحياتي\s+من\s+سنتر\s+[^\n-]+?)\s*-\s*مستر\s+[^\n]+/g,
    `$1 - ${signatureTitle}`
  );

  // Remove any legacy teacher/department phone or inquiry lines so the final inquiry line appears once at the end
  text = text
    .replace(/^\s*📱[^\n]*$/gm, '')
    .replace(/^\s*📞\s*(?:رقم هاتف وواتساب المستر المعتمد للسنتر:|للتواصل(?:\s*\([^)]*\))?\s*:)[^\n]*$/gm, '')
    .replace(/^\s*لأي استفسار تواصل مع الرقم\s*:[^\n]*$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  // Remove any lingering "فريق العمل" label and substitute the assigned member name
  if (memberName) {
    text = text.replace(/\s*-\s*فريق العمل/g, ` - ${memberName}`).replace(/فريق العمل/g, memberName);
  } else {
    text = text.replace(/\s*-\s*فريق العمل/g, '').replace(/فريق العمل/g, deptLabel);
  }

  // Replace existing "مع تحيات مستر: ..." or "مع تحيات: ..." lines, or append closing line
  const hadGreeting = /مع\s+تحيات(?:\s+مستر)?\s*:?[^\n]*/.test(text);
  if (hadGreeting) {
    text = text.replace(/مع\s+تحيات(?:\s+مستر)?\s*:?[^\n]*/g, closingLine);
  } else {
    text = text ? `${text}\n${closingLine}` : closingLine;
  }

  // Always add the department inquiry number line at the very end of the message
  if (inquiryLine) {
    text = `${text.trim()}\n${inquiryLine}`;
  }

  return text.trim();
}
