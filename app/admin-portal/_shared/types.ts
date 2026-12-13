export interface School {
  id: string
  name: string
  short_name: string
  code: string
  tagline: string
  email: string
  phone: string
  address: string
  logo_url?: string | null
  primary_color: string
  is_active: boolean
  feature_report_cards?: boolean
  feature_whatsapp_reports?: boolean
  feature_bulk_sms?: boolean
  feature_certificates?: boolean
  feature_pin_management?: boolean
  feature_timetabling?: boolean
  feature_exam_hub?: boolean
  feature_parent_portal?: boolean
  subscription_plan?: string | null
  subscription_expires_at?: string | null
  enable_pin_login?: boolean
  pin_login_enabled_at?: string | null
  payment_amount?: number | null
}

export interface AuditLog {
  id: string
  action: string
  details: string
  user_type?: string
  teacher_pin?: string
  created_at: string
}

export interface Deadline {
  id: string
  class_id: string
  term: string
  year: number
  deadline_date: string
  is_locked: boolean
  class_name?: string
  exam_type?: string
}
