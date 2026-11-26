import User from '../models/User.js';
import Contact from '../models/Contact.js';
import ContactGroup from '../models/ContactGroup.js';
import EmailTemplate from '../models/EmailTemplate.js';
import Campaign from '../models/Campaign.js';
import EmailLog from '../models/EmailLog.js';
import ScheduledJob from '../models/ScheduledJob.js';

export const seedInitialData = async () => {
  try {
    // 1. Seed or find Demo User
    let admin = await User.findOne({ email: 'demo@mailflow.app' });
    if (!admin) {
      admin = await User.create({
        name: 'Sarah Jenkins',
        email: 'demo@mailflow.app',
        password: 'MailFlow2026!',
        company: 'MailFlow Technologies',
        role: 'admin',
        smtpSettings: {
          host: 'smtp-relay.brevo.com',
          port: 587,
          user: 'mailflow_demo_login',
          pass: 'brevo_demo_key',
          fromEmail: 'notifications@mailflow.app',
          fromName: 'MailFlow Team'
        }
      });
      console.log('[Seeder] Created default demo user: demo@mailflow.app');
    }

    // 2. Seed Contact Groups
    const sampleGroups = [
      { name: 'VIP Engineering Leaders', description: 'C-Level and staff engineers' },
      { name: 'Summer Intern Candidates 2026', description: 'Top college recruitment list' },
      { name: 'Enterprise Prospects', description: 'High-touch B2B organizations' }
    ];

    for (const g of sampleGroups) {
      await ContactGroup.findOneAndUpdate(
        { userId: admin._id, name: g.name },
        { ...g, userId: admin._id },
        { upsert: true }
      );
    }

    // 3. Seed Sample Contacts
    const sampleContacts = [
      {
        userId: admin._id,
        email: 'arun.patel@abctech.io',
        firstName: 'Arun',
        lastName: 'Patel',
        company: 'ABC Technologies',
        companyName: 'ABC Technologies',
        jobTitle: 'Senior Platform Lead',
        phone: '+1 (555) 234-5678',
        group: 'VIP Engineering Leaders',
        tags: ['vip', 'cloud', 'q4-priority']
      },
      {
        userId: admin._id,
        email: 'priya.sharma@xyzsolutions.com',
        firstName: 'Priya',
        lastName: 'Sharma',
        company: 'XYZ Solutions',
        companyName: 'XYZ Solutions',
        jobTitle: 'Director of Engineering',
        phone: '+1 (555) 876-5432',
        group: 'VIP Engineering Leaders',
        tags: ['decision-maker', 'enterprise']
      },
      {
        userId: admin._id,
        email: 'm.chen@apexcloud.co',
        firstName: 'Michael',
        lastName: 'Chen',
        company: 'Apex Cloud Ventures',
        companyName: 'Apex Cloud Ventures',
        jobTitle: 'Chief Technology Officer',
        phone: '+1 (555) 345-6789',
        group: 'Enterprise Prospects',
        tags: ['cto', 'bay-area']
      },
      {
        userId: admin._id,
        email: 'ananya.rao@university.edu',
        firstName: 'Ananya',
        lastName: 'Rao',
        company: 'Tech Institute',
        companyName: 'Tech Institute',
        jobTitle: 'Computer Science Graduate',
        phone: '+1 (555) 456-7890',
        group: 'Summer Intern Candidates 2026',
        tags: ['intern2026', 'honors']
      },
      {
        userId: admin._id,
        email: 'david@millergrowth.io',
        firstName: 'David',
        lastName: 'Miller',
        company: 'Miller Growth Labs',
        companyName: 'Miller Growth Labs',
        jobTitle: 'VP of Growth',
        phone: '+1 (555) 567-8901',
        group: 'Enterprise Prospects',
        tags: ['growth', 'marketing']
      }
    ];

    for (const c of sampleContacts) {
      await Contact.findOneAndUpdate(
        { userId: admin._id, email: c.email },
        c,
        { upsert: true }
      );
    }

    // 4. Seed Prebuilt Templates
    const templates = [
      {
        name: 'Welcome & Onboarding',
        category: 'Welcome Emails',
        description: 'Modern, high-converting welcome email for new platform signups or clients.',
        subject: 'Welcome to MailFlow, {{firstName|there}}! Let’s get you started 🚀',
        html: `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e2e8f0;">
  <div style="background: linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%); padding: 36px 32px; text-align: center; color: #ffffff;">
    <h1 style="margin: 0; font-size: 26px; font-weight: 700;">Welcome to MailFlow</h1>
    <p style="margin: 8px 0 0 0; opacity: 0.9; font-size: 15px;">Your smart email automation journey begins here</p>
  </div>
  <div style="padding: 32px;">
    <p style="font-size: 16px; color: #1e293b; line-height: 1.6; margin-top: 0;">Hello <strong>{{firstName|there}}</strong>,</p>
    <p style="font-size: 15px; color: #475569; line-height: 1.6;">We are thrilled to welcome you and <strong>{{companyName|your organization}}</strong> to MailFlow. With our automated delivery infrastructure, you can now personalize, schedule, and send bulk campaigns with precision.</p>
    <p style="font-size: 14px; color: #64748b;">Your registered email on file is: <strong>{{email}}</strong>.</p>
    <p style="font-size: 14px; color: #334155; margin-top: 24px; font-weight: 500;">Warm regards,<br><strong>The MailFlow Team</strong></p>
  </div>
</div>`,
        isDefault: true
      },
      {
        name: 'Summer Internship Opportunity',
        category: 'Internship Invitations',
        description: 'Professional invitation for college & graduate students for internship roles.',
        subject: 'Opportunity: Summer Engineering Internship at {{companyName|our team}} — {{firstName|Candidate}}',
        html: `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e2e8f0; padding: 32px;">
  <h2 style="color: #4f46e5; margin-top: 0;">Exclusive Internship Invitation</h2>
  <p style="font-size: 15px; color: #334155;">Dear <strong>{{firstName|Student}}</strong>,</p>
  <p style="font-size: 15px; color: #334155; line-height: 1.6;">Based on your background, we are excited to invite you to interview for our <strong>{{jobTitle|Software Engineering Intern}}</strong> role at <strong>{{companyName|ABC Technologies}}</strong>.</p>
  <p style="font-size: 14px; color: #64748b; margin-top: 24px;">Best regards,<br><strong>University Recruiting Team</strong></p>
</div>`,
        isDefault: true
      }
    ];

    for (const t of templates) {
      await EmailTemplate.findOneAndUpdate(
        { name: t.name, isDefault: true },
        t,
        { upsert: true }
      );
    }

    // 5. Seed an Initial Completed Campaign & a Scheduled Campaign
    const existingCampaign = await Campaign.findOne({ userId: admin._id });
    if (!existingCampaign) {
      const pastCampaign = await Campaign.create({
        userId: admin._id,
        name: 'Q4 Product Launch Announcement',
        description: 'Initial customer announcement with personalizations',
        senderName: 'Sarah Jenkins',
        senderEmail: 'sarah@mailflow.app',
        replyTo: 'outreach@mailflow.app',
        subject: 'Exciting news for {{firstName|Friend}} at {{companyName}}! 🚀',
        body: `<p>Hello {{firstName}},</p><p>We have launched MailFlow v2.0 for {{companyName}}. We'd love your feedback!</p><p>Best regards,<br>MailFlow Team</p>`,
        status: 'completed',
        totalRecipients: 5,
        sentCount: 5,
        deliveredCount: 5,
        openedCount: 4,
        failedCount: 0,
        sentAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
        completedAt: new Date(Date.now() - 24 * 60 * 60 * 1000 + 10000)
      });

      // Seed email logs for this campaign
      const contacts = await Contact.find({ userId: admin._id });
      for (const [idx, c] of contacts.entries()) {
        await EmailLog.create({
          campaignId: pastCampaign._id,
          userId: admin._id,
          contactId: c._id,
          recipientEmail: c.email,
          recipientName: `${c.firstName} ${c.lastName}`.trim(),
          status: idx === 0 ? 'opened' : 'delivered',
          sentAt: pastCampaign.sentAt,
          deliveredAt: pastCampaign.sentAt,
          openedAt: idx === 0 ? new Date() : undefined
        });
      }

      // Seed an upcoming scheduled campaign
      const futureDate = new Date();
      futureDate.setDate(futureDate.getDate() + 3);
      futureDate.setHours(14, 0, 0, 0);

      const scheduledCamp = await Campaign.create({
        userId: admin._id,
        name: 'Campus Recruitment Batch #2',
        description: 'Scheduled invitation for university candidates',
        senderName: 'MailFlow University Relations',
        senderEmail: 'internships@mailflow.app',
        subject: 'Internship Opportunity: Technical Interview Slot for {{firstName|Candidate}}',
        body: `<p>Hi {{firstName}},</p><p>Your interview slot for {{companyName}} is ready.</p>`,
        status: 'scheduled',
        scheduledAt: futureDate,
        totalRecipients: 3
      });

      await ScheduledJob.create({
        campaignId: scheduledCamp._id,
        userId: admin._id,
        scheduledAt: futureDate,
        status: 'pending'
      });

      console.log('[Seeder] Seeded sample completed and scheduled campaigns with analytics logs.');
    }
  } catch (err) {
    console.warn('[Seeder Warning] Data seeding skipped or encountered error:', err.message);
  }
};
