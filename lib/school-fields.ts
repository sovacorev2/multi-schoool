// The only columns of "schools" a browser may read. Migration 031 grants
// exactly these to the public key, so asking for any other column (or "*")
// from a page fails. tests/public-reads.test.mjs keeps the two in step.
//
// Contact details: getSchoolContact. Payment and subscription details:
// super admin only (app/actions/school-details.ts).
export const PUBLIC_SCHOOL_COLUMNS =
  'id, name, short_name, code, tagline, logo_url, primary_color, is_active, feature_report_cards, feature_whatsapp_reports, feature_bulk_sms, feature_certificates, feature_pin_management, feature_timetabling, feature_exam_hub, enable_pin_login, pin_login_enabled_at'
