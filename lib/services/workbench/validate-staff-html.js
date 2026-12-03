import { STAFF_HTML_FORMAT, isCanonicalStaffHtml } from '../../../shared/utils/staff-html';
import { ServiceHttpError } from '../service-http-error';

export function validateStaffHtml(format, value, limit) {
  if (format !== STAFF_HTML_FORMAT) {
    throw new ServiceHttpError('Reload the editor to save formatted text.', { httpStatus: 409 });
  }
  if (typeof value !== 'string' || value.length > limit || !isCanonicalStaffHtml(value)) {
    throw new ServiceHttpError('The formatted text is invalid or exceeds the field limit.', { httpStatus: 400 });
  }
}
