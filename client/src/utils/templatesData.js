/**
 * Professional SaaS Pre-Built Email Templates
 * Covers: Welcome, Internship, Job Recruitment, Business Promotion, Event Invitation, Follow-up, Newsletter
 */

export const PREBUILT_TEMPLATES = [
  {
    id: 'video-editing-shorts-reels',
    name: 'Video Editing Pitch — Viral Shorts & Reels Repurposing (Text Format)',
    category: 'Video Editing Pitch',
    description: 'High-converting text email for creators & brands to repurpose content into viral Reels, Shorts, and TikToks.',
    subject: 'Quick question about video editing for {{companyName|your brand}}, {{firstName|there}}',
    format: 'text',
    html: `Hey {{firstName|there}},

I came across {{companyName|your brand}} and noticed the high-quality content you’ve been putting out recently.

Quick question: Are you currently repurposing your video content into viral short-form clips for Instagram Reels, YouTube Shorts, and TikTok?

We help creators and brands like {{companyName|yours}} scale organic reach and client acquisition by transforming raw footage into high-retention short-form videos featuring:
- Hook-focused first 3 seconds to immediately stop viewers from scrolling
- Dynamic Alex Hormozi-style animated captions and sound effects
- Fast-paced retention editing (zooms, seamless cuts, B-roll, pattern interrupts)
- Rapid 24 to 48-hour turnarounds on all deliverables

Would you be open to a free 30-second sample edit using one of your existing clips so you can evaluate our quality firsthand? No obligations at all.

If you are interested, reply "Send footage" and I will send over a private upload link!

Best regards,

{{senderName|Video Editing Lead}}`
  },
  {
    id: 'video-editing-youtube-retention',
    name: 'Video Editing Pitch — YouTube Long-Form & Retention Optimization (Text Format)',
    category: 'Video Editing Pitch',
    description: 'Persuasive text pitch focusing on increasing watch time, average view duration (AVD), and YouTube audience retention.',
    subject: 'Video editing proposal for {{companyName|your channel}} — {{firstName|there}}',
    format: 'text',
    html: `Hi {{firstName|there}},

Big fan of the content you're creating at {{companyName|your channel}}.

I was watching your recent video and noticed a few simple pacing adjustments in the intro and transitions that could significantly increase your Average View Duration (AVD) and click-through retention by 15-25%.

We specialize in high-retention YouTube editing for founders, creators, and brands:
- Tight storytelling pacing with zero dead air or awkward pauses
- Custom motion graphics, animated key takeaways, and relevant cinematic B-roll
- Audio sweetening and multi-layered sound design
- High-CTR thumbnail concepts designed alongside the edit to boost clicks

I'd love to edit your next video completely free as a test run. If you love the result, we can discuss a monthly arrangement. If not, you still keep the fully polished video at no cost.

Would this Thursday or Friday work for a quick 5-minute chat?

Cheers,

{{senderName|Senior Video Editor}}`
  },
  {
    id: 'video-editing-commercial-ads',
    name: 'Video Editing Pitch — E-Commerce & Product Video Ads (Text Format)',
    category: 'Video Editing Pitch',
    description: 'Direct-response text pitch for DTC & e-commerce brands needing high-converting video ad creatives for Meta & TikTok.',
    subject: 'High-converting video ad editing for {{companyName|your team}}',
    format: 'text',
    html: `Hi {{firstName|there}},

I've been following {{companyName|your brand}}'s product line and love what you've built.

Are you running paid video ads on Meta (Facebook/Instagram), TikTok, or YouTube right now?

We help e-commerce and DTC brands scale their return on ad spend (ROAS) and lower customer acquisition costs (CAC) by producing high-converting direct-response video ad creatives:
- 5+ winning hook variations per concept to fight ad fatigue
- UGC-style editing with native TikTok/Reels pacing and dynamic text overlays
- Clear, conversion-focused call-to-actions (CTAs) structured for clicks
- Rapid 48-hour turnaround on revisions

We recently helped an e-commerce client scale from 1.8x to 3.4x ROAS simply by testing creative hook variations on their hero product.

Would you be open to seeing 2-3 free video ad angle concepts we mapped out specifically for {{companyName|your brand}}?

Best,

{{senderName|Creative Director}}`
  },
  {
    id: 'video-editing-followup-bump',
    name: 'Video Editing Pitch — Follow-Up Bump & Free Sample (Text Format)',
    category: 'Video Editing Pitch',
    description: 'Short, natural follow-up bump to revive unanswered video editing client outreach.',
    subject: 'Following up — video editing sample for {{companyName|your team}}',
    format: 'text',
    html: `Hey {{firstName|there}},

Just bumping this to the top of your inbox in case it got buried under other emails.

I know you're super busy running {{companyName|your business}}, so I'll keep this short:

The offer still stands — send me 2-3 minutes of raw video footage from your latest project, and my team will edit, color-grade, and sound-design a high-retention sample for you free of charge.

If you'd like to test us out, just reply "Yes" and I'll shoot over the private upload link!

Warmly,

{{senderName|Video Production Lead}}`
  },
  {
    id: 'welcome-onboarding',
    name: 'Welcome & Onboarding',
    category: 'Welcome Emails',
    description: 'Modern, high-converting welcome email for new platform signups or clients.',
    subject: 'Welcome to MailFlow, {{firstName|there}}! Let’s get you started 🚀',
    html: `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e2e8f0;">
  <div style="background: linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%); padding: 36px 32px; text-align: center; color: #ffffff;">
    <h1 style="margin: 0; font-size: 26px; font-weight: 700; letter-spacing: -0.5px;">Welcome to MailFlow</h1>
    <p style="margin: 8px 0 0 0; opacity: 0.9; font-size: 15px;">Your smart email automation journey begins here</p>
  </div>
  
  <div style="padding: 32px;">
    <p style="font-size: 16px; color: #1e293b; line-height: 1.6; margin-top: 0;">
      Hello <strong>{{firstName|there}}</strong>,
    </p>
    <p style="font-size: 15px; color: #475569; line-height: 1.6;">
      We are thrilled to welcome you and <strong>{{companyName|your organization}}</strong> to MailFlow. With our automated delivery infrastructure, you can now personalize, schedule, and send bulk campaigns with precision.
    </p>
    
    <div style="background-color: #f8fafc; border-left: 4px solid #4f46e5; border-radius: 6px; padding: 16px; margin: 24px 0;">
      <h3 style="margin: 0 0 8px 0; font-size: 14px; font-weight: 600; color: #1e293b; text-transform: uppercase; letter-spacing: 0.5px;">Quick Setup Checklist:</h3>
      <ul style="margin: 0; padding-left: 20px; color: #475569; font-size: 14px; line-height: 1.7;">
        <li>Import or sync your recipient contacts</li>
        <li>Configure your custom sender signature & SMTP</li>
        <li>Pick a pre-built template or craft your personalized copy</li>
      </ul>
    </div>
    
    <div style="text-align: center; margin: 32px 0;">
      <a href="https://mailflow.app/dashboard" style="background-color: #4f46e5; color: #ffffff; padding: 12px 28px; border-radius: 8px; font-size: 15px; font-weight: 600; text-decoration: none; display: inline-block;">
        Launch Your First Campaign &rarr;
      </a>
    </div>

    <p style="font-size: 14px; color: #64748b; line-height: 1.5; margin-bottom: 0;">
      Your registered email on file is: <strong>{{email}}</strong>. If you have questions, our engineering and support team is ready to assist.
    </p>
    
    <p style="font-size: 14px; color: #334155; margin-top: 24px; font-weight: 500;">
      Warm regards,<br>
      <strong>The MailFlow Team</strong>
    </p>
  </div>

  <div style="background-color: #f1f5f9; padding: 16px 32px; text-align: center; font-size: 12px; color: #94a3b8; border-top: 1px solid #e2e8f0;">
    <p style="margin: 0;">Sent with MailFlow &bull; <a href="{{unsubscribeUrl}}" style="color: #64748b; text-decoration: underline;">Unsubscribe</a></p>
  </div>
</div>`
  },
  {
    id: 'internship-invitation',
    name: 'Internship Invitation',
    category: 'Internship Invitations',
    description: 'Professional invitation for college & graduate students for internship roles.',
    subject: 'Opportunity: Summer Engineering Internship at {{companyName|our team}} — {{firstName|Candidate}}',
    html: `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e2e8f0;">
  <div style="border-bottom: 3px solid #6366f1; padding: 28px 32px; background-color: #ffffff;">
    <span style="font-size: 12px; font-weight: 700; color: #4f46e5; text-transform: uppercase; letter-spacing: 1px;">Internship Program 2026</span>
    <h1 style="margin: 8px 0 0 0; font-size: 22px; color: #0f172a; font-weight: 700;">Exclusive Internship Invitation</h1>
  </div>
  
  <div style="padding: 32px;">
    <p style="font-size: 16px; color: #1e293b; margin-top: 0;">
      Dear <strong>{{firstName|Student}}</strong>,
    </p>
    <p style="font-size: 15px; color: #475569; line-height: 1.6;">
      Based on your impressive background and academic achievements, we are excited to invite you to interview for our upcoming <strong>{{jobTitle|Software Engineering Intern}}</strong> role at <strong>{{companyName|ABC Technologies}}</strong>.
    </p>
    
    <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 20px; margin: 24px 0;">
      <h3 style="margin-top: 0; font-size: 15px; color: #1e293b;">Program Highlights:</h3>
      <ul style="margin: 0; padding-left: 20px; color: #475569; font-size: 14px; line-height: 1.8;">
        <li>Hands-on mentorship from senior staff engineers</li>
        <li>Direct contribution to production microservices and UI platforms</li>
        <li>Competitive stipend, equipment stipend, and full-time conversion track</li>
      </ul>
    </div>

    <p style="font-size: 15px; color: #475569; line-height: 1.6;">
      We have scheduled an initial 20-minute introductory conversation. Please click below to select a time slot that matches your availability:
    </p>

    <div style="text-align: center; margin: 28px 0;">
      <a href="https://calendly.com/talent-interns" style="background-color: #4f46e5; color: #ffffff; padding: 12px 28px; border-radius: 8px; font-size: 14px; font-weight: 600; text-decoration: none; display: inline-block;">
        Select Your Interview Slot &rarr;
      </a>
    </div>

    <p style="font-size: 14px; color: #64748b; line-height: 1.5;">
      Best regards,<br>
      <strong>Talent Acquisition & University Relations</strong><br>
      {{companyName|ABC Technologies}}
    </p>
  </div>

  <div style="background-color: #f8fafc; padding: 14px 32px; text-align: center; font-size: 12px; color: #94a3b8; border-top: 1px solid #e2e8f0;">
    <p style="margin: 0;">Sent to {{email}} &bull; <a href="{{unsubscribeUrl}}" style="color: #64748b; text-decoration: underline;">Opt out of recruiting emails</a></p>
  </div>
</div>`
  },
  {
    id: 'job-recruitment',
    name: 'Job Recruitment Outreach',
    category: 'Job Recruitment',
    description: 'High-response personalized executive or tech recruitment email.',
    subject: 'Exciting {{jobTitle|Engineering}} opportunity for you at {{companyName|our team}}',
    html: `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e2e8f0;">
  <div style="padding: 32px;">
    <p style="font-size: 16px; color: #0f172a; margin-top: 0;">
      Hi <strong>{{firstName|there}}</strong>,
    </p>
    <p style="font-size: 15px; color: #334155; line-height: 1.6;">
      I hope your week is off to a great start! I came across your profile and was thoroughly impressed by your work and expertise.
    </p>
    <p style="font-size: 15px; color: #334155; line-height: 1.6;">
      We are actively looking for a top-tier <strong>{{jobTitle|Senior Full-Stack Engineer}}</strong> to join our core engineering group at <strong>{{companyName|ABC Technologies}}</strong>. Knowing your background, you would be a stellar fit for leading our core distributed architecture.
    </p>
    
    <div style="background-color: #f8fafc; border-radius: 8px; padding: 18px; margin: 20px 0; border: 1px dashed #cbd5e1;">
      <p style="margin: 0; font-size: 14px; color: #475569; line-height: 1.6;">
        📍 <strong>Location:</strong> Hybrid / Remote<br>
        💼 <strong>Role:</strong> {{jobTitle|Technical Lead / Senior Engineer}}<br>
        📈 <strong>Compensation:</strong> Top of market base + significant equity
      </p>
    </div>

    <p style="font-size: 15px; color: #334155; line-height: 1.6;">
      Would you have 10-15 minutes this Thursday or Friday for an informal conversation? Happy to share specifics and answer any questions.
    </p>

    <div style="margin: 28px 0;">
      <a href="https://calendly.com/recruiting" style="background-color: #4f46e5; color: #ffffff; padding: 11px 24px; border-radius: 6px; font-size: 14px; font-weight: 600; text-decoration: none; display: inline-block;">
        Book a Quick Chat &rarr;
      </a>
    </div>

    <p style="font-size: 14px; color: #64748b; margin-bottom: 0;">
      Cheers,<br>
      <strong>Recruiting Team</strong><br>
      {{companyName|ABC Technologies}}
    </p>
  </div>
  <div style="background-color: #f1f5f9; padding: 14px 32px; font-size: 12px; color: #94a3b8; text-align: center;">
    <a href="{{unsubscribeUrl}}" style="color: #64748b; text-decoration: underline;">Unsubscribe</a> if you are not open to new career opportunities.
  </div>
</div>`
  },
  {
    id: 'business-promotion',
    name: 'Business Promotion & Special Offer',
    category: 'Business Promotions',
    description: 'Drive conversions with a limited-time incentive or feature announcement.',
    subject: 'Special offer for {{companyName|your business}}: Upgrade with 30% off 🎉',
    html: `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e2e8f0;">
  <div style="background: linear-gradient(135deg, #1e1b4b 0%, #312e81 100%); padding: 36px 32px; text-align: center; color: #ffffff;">
    <span style="background: rgba(255,255,255,0.15); font-size: 12px; font-weight: 600; padding: 4px 12px; border-radius: 20px; text-transform: uppercase;">Exclusive VIP Access</span>
    <h1 style="margin: 16px 0 8px 0; font-size: 26px; font-weight: 800;">Scale Your Outreach, {{firstName|Partner}}</h1>
    <p style="margin: 0; font-size: 15px; color: #c7d2fe;">Unlock high-volume automation for {{companyName|your team}}</p>
  </div>
  
  <div style="padding: 32px;">
    <p style="font-size: 15px; color: #334155; line-height: 1.6; margin-top: 0;">
      Hi {{firstName|there}},
    </p>
    <p style="font-size: 15px; color: #334155; line-height: 1.6;">
      We know how important reliable deliverability and personalized communication are for <strong>{{companyName|your company}}</strong>. For this week only, get <strong>30% off</strong> all Enterprise plans.
    </p>

    <div style="background-color: #fdf4ff; border: 1px solid #f0abfc; border-radius: 10px; padding: 20px; text-align: center; margin: 24px 0;">
      <span style="font-size: 13px; font-weight: 600; color: #a21caf; text-transform: uppercase;">Use Coupon Code at Checkout</span>
      <div style="font-family: monospace; font-size: 24px; font-weight: 700; color: #86198f; letter-spacing: 2px; margin: 8px 0;">FLOW30OFF</div>
      <span style="font-size: 12px; color: #701a75;">Valid through this Friday midnight</span>
    </div>

    <div style="text-align: center; margin: 28px 0;">
      <a href="https://mailflow.app/upgrade" style="background-color: #7c3aed; color: #ffffff; padding: 13px 32px; border-radius: 8px; font-size: 15px; font-weight: 600; text-decoration: none; display: inline-block;">
        Claim Your 30% Discount &rarr;
      </a>
    </div>

    <p style="font-size: 14px; color: #64748b; margin-bottom: 0;">
      Best,<br>
      <strong>Growth & Partnerships Team</strong>
    </p>
  </div>

  <div style="background-color: #f8fafc; padding: 16px 32px; text-align: center; font-size: 12px; color: #94a3b8; border-top: 1px solid #e2e8f0;">
    <p style="margin: 0;">MailFlow Technologies &bull; Sent to {{email}} &bull; <a href="{{unsubscribeUrl}}" style="color: #64748b;">Unsubscribe</a></p>
  </div>
</div>`
  },
  {
    id: 'event-invitation',
    name: 'Event / Webinar Invitation',
    category: 'Event Invitations',
    description: 'Engaging invitation for webinars, product demo sessions, or in-person summits.',
    subject: '{{firstName|You’re invited}}: Live Virtual Masterclass on Modern Email Infrastructure',
    html: `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e2e8f0;">
  <div style="background-color: #0f172a; padding: 32px; text-align: center; color: #ffffff;">
    <span style="font-size: 11px; font-weight: 700; color: #38bdf8; text-transform: uppercase; letter-spacing: 1.5px;">Live Interactive Masterclass</span>
    <h1 style="margin: 12px 0 0 0; font-size: 24px; font-weight: 700;">Zero to 100k Emails/Day: High Deliverability Masterclass</h1>
  </div>
  
  <div style="padding: 32px;">
    <p style="font-size: 16px; color: #1e293b; margin-top: 0;">
      Hi <strong>{{firstName|there}}</strong>,
    </p>
    <p style="font-size: 15px; color: #475569; line-height: 1.6;">
      Join us for an exclusive 45-minute live technical session tailored for forward-thinking engineering and marketing leaders at <strong>{{companyName|modern organizations}}</strong>.
    </p>

    <div style="background-color: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; padding: 16px; margin: 24px 0;">
      <p style="margin: 0; font-size: 14px; color: #166534; line-height: 1.7;">
        📅 <strong>Date:</strong> Next Wednesday at 10:00 AM PST<br>
        ⏱️ <strong>Duration:</strong> 45 minutes + 15 min live Q&A<br>
        🎙️ <strong>Speaker:</strong> Head of Deliverability & System Architect
      </p>
    </div>

    <div style="text-align: center; margin: 28px 0;">
      <a href="https://mailflow.app/webinar" style="background-color: #059669; color: #ffffff; padding: 12px 28px; border-radius: 8px; font-size: 14px; font-weight: 600; text-decoration: none; display: inline-block;">
        Save Your Seat (Free) &rarr;
      </a>
    </div>

    <p style="font-size: 14px; color: #64748b;">
      Can’t make the live session? Register anyway and we’ll send the high-definition recording straight to <strong>{{email}}</strong>.
    </p>
  </div>
  <div style="background-color: #f8fafc; padding: 14px 32px; text-align: center; font-size: 12px; color: #94a3b8; border-top: 1px solid #e2e8f0;">
    <a href="{{unsubscribeUrl}}" style="color: #64748b;">Unsubscribe</a> from event invitations
  </div>
</div>`
  },
  {
    id: 'follow-up-email',
    name: 'Follow-up & Meeting Check-in',
    category: 'Follow-up Emails',
    description: 'Polite, effective follow-up to reconnect with prospects or clients.',
    subject: 'Following up on our conversation, {{firstName|there}}',
    html: `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 8px; border: 1px solid #e2e8f0; padding: 32px;">
  <p style="font-size: 15px; color: #1e293b; margin-top: 0; line-height: 1.6;">
    Hi <strong>{{firstName|there}}</strong>,
  </p>
  <p style="font-size: 15px; color: #334155; line-height: 1.6;">
    I hope you’ve been having a productive week!
  </p>
  <p style="font-size: 15px; color: #334155; line-height: 1.6;">
    I’m following up on our recent chat regarding how MailFlow can assist <strong>{{companyName|your team}}</strong> with automated bulk delivery and personalized subscriber engagement.
  </p>
  <p style="font-size: 15px; color: #334155; line-height: 1.6;">
    Did you have a chance to review the proposal? Let me know if you’d like to jump on a short 10-minute call to answer any technical questions.
  </p>
  <p style="font-size: 15px; color: #334155; line-height: 1.6;">
    Looking forward to hearing from you!
  </p>
  <p style="font-size: 14px; color: #475569; margin-top: 24px; line-height: 1.5;">
    Warmly,<br>
    <strong>Account Executive</strong><br>
    MailFlow Platform
  </p>
  <div style="margin-top: 32px; pt: 16px; border-top: 1px solid #f1f5f9; font-size: 12px; color: #94a3b8;">
    <a href="{{unsubscribeUrl}}" style="color: #94a3b8; text-decoration: underline;">Click here to unsubscribe</a>
  </div>
</div>`
  },
  {
    id: 'newsletter-digest',
    name: 'Weekly SaaS & Tech Newsletter',
    category: 'Newsletter Emails',
    description: 'Clean newsletter digest layout with articles, curated reads, and tips.',
    subject: 'MailFlow Pulse: Top deliverability hacks for {{companyName|growth teams}}',
    html: `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e2e8f0;">
  <div style="background-color: #4f46e5; padding: 24px 32px; color: #ffffff; display: flex; justify-content: space-between; align-items: center;">
    <h2 style="margin: 0; font-size: 20px; font-weight: 700;">MailFlow Pulse #42</h2>
    <span style="font-size: 13px; opacity: 0.9;">{{currentDate}}</span>
  </div>
  
  <div style="padding: 32px;">
    <p style="font-size: 15px; color: #334155; margin-top: 0;">
      Hey <strong>{{firstName|Subscriber}}</strong>,
    </p>
    <p style="font-size: 15px; color: #475569; line-height: 1.6;">
      Welcome to this week’s issue of the MailFlow Pulse newsletter, curated specifically for engineers and growth operators at <strong>{{companyName|innovative companies}}</strong>.
    </p>

    <div style="margin: 28px 0; border-bottom: 1px solid #f1f5f9; padding-bottom: 20px;">
      <h3 style="margin: 0 0 8px 0; font-size: 16px; color: #0f172a;">1. How to achieve 99.4% inbox placement with automated warmup</h3>
      <p style="margin: 0; font-size: 14px; color: #64748b; line-height: 1.6;">
        Learn how smart domain throttling, DKIM/SPF verification, and gradual volume ramping keep your sender reputation pristine.
      </p>
      <a href="https://mailflow.app/blog/inbox-placement" style="color: #4f46e5; font-size: 13px; font-weight: 600; text-decoration: none; display: inline-block; margin-top: 8px;">Read Full Article &rarr;</a>
    </div>

    <div style="margin: 28px 0; border-bottom: 1px solid #f1f5f9; padding-bottom: 20px;">
      <h3 style="margin: 0 0 8px 0; font-size: 16px; color: #0f172a;">2. Dynamic Fallbacks in Subject Lines</h3>
      <p style="margin: 0; font-size: 14px; color: #64748b; line-height: 1.6;">
        Avoid awkward empty spaces in email titles. Use fallback syntax like <code>{{firstName|Leader}}</code> to maintain a natural tone every time.
      </p>
    </div>

    <p style="font-size: 14px; color: #475569; margin-top: 24px;">
      Got a topic you want us to cover? Reply directly to this email!
    </p>
  </div>

  <div style="background-color: #f8fafc; padding: 18px 32px; text-align: center; font-size: 12px; color: #94a3b8; border-top: 1px solid #e2e8f0;">
    <p style="margin: 0 0 6px 0;">You received this email because you subscribed at mailflow.app.</p>
    <a href="{{unsubscribeUrl}}" style="color: #64748b;">Unsubscribe</a> &bull; <a href="#" style="color: #64748b;">Manage Preferences</a>
  </div>
</div>`
  }
];
