import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { sendMail } from '@/lib/mailer'
import { getIdentity, isUuid, logActivity } from '@/lib/server/access'
import { isTestEmail } from '@/lib/test-school'

function escapeHtml(v: unknown): string {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string))
}

// Emails a teacher their login PIN and class/subject assignments.
//
// SECURITY: this used to send whatever email/PIN/name the browser supplied,
// to any address, with no login: an open mail relay that could send
// convincing "ShuleTech" emails to anyone. Now:
//  * a teacherId is required; address, name, PIN and assignments all come
//    from the database, so the PIN only ever goes to the teacher's own email
//  * the caller must be the signed-in admin of that teacher's school (or super admin)
//  * every value placed in the HTML is escaped
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}))
    const teacherId = body?.teacherId
    if (!isUuid(teacherId)) {
      return NextResponse.json({ success: false, error: 'Teacher not found' }, { status: 400 })
    }

    const supabase = await createClient()
    const { data: teacher } = await supabase
      .from('teacher_accounts')
      .select('email, first_name, last_name, pin, school_id')
      .eq('id', teacherId)
      .single()
    if (!teacher) {
      return NextResponse.json({ success: false, error: 'Teacher not found' }, { status: 404 })
    }

    const id = await getIdentity()
    if (id.adminSchoolId !== teacher.school_id && !id.superAdmin) {
      return NextResponse.json({ success: false, error: 'Please log in as the school admin again.' }, { status: 401 })
    }

    const [{ data: school }, { data: rows }] = await Promise.all([
      supabase.from('schools').select('name').eq('id', teacher.school_id).single(),
      supabase
        .from('teacher_assignments')
        .select('classes:class_id ( name ), subjects:subject_id ( name )')
        .eq('user_id', teacherId)
        .eq('school_id', teacher.school_id)
        .eq('is_active', true),
    ])

    if (!teacher.email || !teacher.pin) {
      return NextResponse.json(
        { success: false, error: !teacher.email ? 'Teacher has no email address' : 'Teacher has no PIN set' },
        { status: 400 },
      )
    }

    if (isTestEmail(teacher.email)) {
      return NextResponse.json({ success: false, error: 'This is a test teacher, so no email was sent.' }, { status: 400 })
    }

    const one = (v: any) => (Array.isArray(v) ? v[0] : v)
    const assignments = (rows || []).map((r: any) => ({
      className: escapeHtml(one(r.classes)?.name || ''),
      subjectName: escapeHtml(one(r.subjects)?.name || 'Class teacher (all subjects)'),
    }))
    const email: string = teacher.email
    const pin = escapeHtml(teacher.pin)
    const firstName = escapeHtml(teacher.first_name || 'Teacher')
    const lastName = escapeHtml(teacher.last_name || '')
    const rawSchoolName: string = school?.name || 'ShuleTech'
    const schoolName = escapeHtml(rawSchoolName)

    const emailHTML = `
    <!DOCTYPE html>
    <html>
      <head>
        <style>
          body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; margin: 0; padding: 0; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background-color: #2c3e50; color: white; padding: 20px; border-radius: 5px 5px 0 0; }
          .content { background-color: #f9f9f9; padding: 20px; border: 1px solid #ddd; border-radius: 0 0 5px 5px; }
          .pin-box { background-color: white; padding: 20px; border-left: 4px solid #3498db; margin: 20px 0; text-align: center; }
          .pin-number { font-size: 48px; font-weight: bold; color: #3498db; letter-spacing: 10px; font-family: monospace; }
          .section { margin: 20px 0; }
          .warning { background-color: #fff3cd; padding: 15px; border-radius: 5px; border-left: 4px solid #ffc107; margin: 20px 0; }
          .footer { color: #666; font-size: 12px; text-align: center; margin-top: 30px; padding-top: 20px; border-top: 1px solid #ddd; }
          table { width: 100%; border-collapse: collapse; margin: 15px 0; }
          th, td { padding: 10px; text-align: left; border: 1px solid #ddd; }
          th { background-color: #3498db; color: white; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>Welcome to ShuleTech ${schoolName}! 👋</h1>
          </div>

          <div class="content">
            <p>Dear <strong>${firstName} ${lastName}</strong>,</p>
            
            <p>Your teacher account has been successfully created and activated in the ShuleTech examination system. You can now access the portal to enter and manage learner marks.</p>

            <div class="section">
              <h2 style="color: #2c3e50;">Your Unique Access PIN</h2>
              <div class="pin-box">
                <p style="margin: 0 0 10px 0; color: #666;">Your 4-digit PIN code:</p>
                <div class="pin-number">${pin}</div>
                <p style="margin: 10px 0 0 0; color: #666; font-size: 14px;">Use this PIN every time you log in</p>
              </div>
            </div>

            <div class="section">
              <h3 style="color: #2c3e50;">How to Login</h3>
              <ol>
                <li>Visit the ShuleTech teacher login page</li>
                <li>Select your school: <strong>${schoolName}</strong></li>
                <li>Enter your unique PIN: <strong>${pin}</strong></li>
                <li>Click Login</li>
                <li>You will see only your assigned classes and subjects</li>
              </ol>
              <p style="background-color: #e8f4f8; padding: 10px; border-radius: 5px; margin-top: 10px;">
                <strong>Note:</strong> Your PIN is all you need to login. No password is required.
              </p>
            </div>

            <div class="warning">
              <h3 style="margin: 0 0 10px 0; color: #856404;">⚠️ IMPORTANT SECURITY NOTICE</h3>
              <ul style="margin: 0; padding-left: 20px; color: #856404;">
                <li><strong>NEVER share your PIN</strong> with anyone (other teachers, learners, parents, etc.)</li>
                <li><strong>KEEP your PIN safe</strong> - it identifies you in the system</li>
                <li>If you <strong>forget your PIN</strong>, contact your school administrator immediately</li>
                <li><strong>Protect learner data</strong> - your PIN protects sensitive student information</li>
                <li>If you suspect someone knows your PIN, ask your admin to generate a new one</li>
              </ul>
            </div>

            <div class="section">
              <h3 style="color: #2c3e50;">Your Assigned Classes and Subjects</h3>
              <p>You can view, enter, and edit marks only for these classes and subjects:</p>
              ${assignments && assignments.length > 0 ? `
              <table style="width: 100%; border-collapse: collapse; margin: 15px 0;">
                <thead>
                  <tr style="background-color: #3498db; color: white;">
                    <th style="padding: 10px; text-align: left; border: 1px solid #ddd;">Class</th>
                    <th style="padding: 10px; text-align: left; border: 1px solid #ddd;">Subject</th>
                  </tr>
                </thead>
                <tbody>
                  ${assignments.map(a => `
                    <tr style="background-color: #f9f9f9;">
                      <td style="padding: 10px; border: 1px solid #ddd;"><strong>${a.className}</strong></td>
                      <td style="padding: 10px; border: 1px solid #ddd;">${a.subjectName}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
              ` : `
              <p style="background-color: #e8f5e9; padding: 10px; border-radius: 5px; border-left: 4px solid #4caf50; color: #2e7d32;">
                ✓ Your assignments have been configured. You can now log in and access your classes and subjects.
              </p>
              `}
            </div>

            <div class="section">
              <h3 style="color: #2c3e50;">Need Help?</h3>
              <p>If you have any questions or encounter issues logging in, please contact your school administration team immediately.</p>
              <p>Do not share this email with anyone - it contains sensitive information.</p>
            </div>

            <p style="margin-top: 30px;">Best regards,<br><strong>ShuleTech Examination System</strong></p>
          </div>

          <div class="footer">
            <p>This email contains sensitive information. Please keep it secure.</p>
            <p>Generated for ${schoolName} - ${new Date().toLocaleDateString()}</p>
          </div>
        </div>
      </body>
    </html>
    `

    const result = await sendMail({
      to: email,
      subject: `Welcome to ShuleTech ${rawSchoolName} - Your PIN: ${teacher.pin}`,
      html: emailHTML,
    })

    if (!result.success) {
      console.error('[send-teacher-email] failed for', email, result.error)
      return NextResponse.json({ success: false, error: result.error }, { status: 500 })
    }

    return NextResponse.json({
      success: true,
      message: 'Welcome email sent successfully',
      email: email,
      messageId: result.messageId,
    })
  } catch (error) {
    console.error('[v0] Error sending email:', error)
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Failed to send email' },
      { status: 500 },
    )
  }
}
