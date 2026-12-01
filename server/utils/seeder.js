import EmailTemplate from '../models/EmailTemplate.js';

export const seedInitialData = async () => {
  try {
    const videoTemplates = [
      {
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

{{senderName|Video Editing Lead}}`,
        isDefault: true
      },
      {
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

{{senderName|Senior Video Editor}}`,
        isDefault: true
      },
      {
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

{{senderName|Creative Director}}`,
        isDefault: true
      },
      {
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

{{senderName|Video Production Lead}}`,
        isDefault: true
      }
    ];

    for (const t of videoTemplates) {
      await EmailTemplate.findOneAndUpdate(
        { name: t.name, isDefault: true, userId: null },
        { $set: { ...t, userId: null, isDefault: true } },
        { upsert: true }
      );
    }

    const defaultTemplateCount = await EmailTemplate.countDocuments({ isDefault: true, userId: null });
    if (defaultTemplateCount <= videoTemplates.length) {
      const templates = [
        {
          name: 'Welcome & Onboarding',
          category: 'Welcome Emails',
          description: 'Modern, high-converting welcome email for new signups or clients.',
          subject: 'Welcome to MailFlow, {{firstName|there}}! Let’s get you started 🚀',
          format: 'text',
          html: `Hello {{firstName|there}},

We are thrilled to welcome you and {{companyName|your organization}} to MailFlow!

With our automated delivery infrastructure, you can now personalize, schedule, and send bulk email campaigns with confidence.

Quick Checklist:
1. Import or sync your recipient contacts
2. Configure your custom sender signature & SMTP
3. Pick a pre-built template or craft your personalized copy

If you have questions, our team is always ready to assist.

Warm regards,

{{senderName|The MailFlow Team}}`,
          isDefault: true
        }
      ];

      for (const t of templates) {
        await EmailTemplate.findOneAndUpdate(
          { name: t.name, isDefault: true, userId: null },
          { $set: { ...t, userId: null, isDefault: true } },
          { upsert: true }
        );
      }
    }
  } catch (err) {
    console.error('[Seeder] Error checking initial templates:', err.message);
  }
};
