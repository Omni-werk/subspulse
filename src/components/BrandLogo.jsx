import React, { useState } from 'react';
import { CATEGORY_STYLES, getInitials } from '../lib/format.js';

// Curated brand domain & surface map for Ghanaian telecoms, banks, and global subscriptions
const BRAND_MAP = [
  // Ghana Telecom & ISPs
  { match: /\bmtn\b/i, domain: 'mtn.com.gh', bg: '#FFCC00' },
  { match: /telecel|vodafone/i, domain: 'telecel.com.gh', bg: '#FFFFFF' },
  { match: /airteltigo|\bat\s*ghana\b/i, domain: 'at.com.gh', bg: '#FFFFFF' },
  { match: /starlink/i, domain: 'starlink.com', bg: '#FFFFFF' },
  { match: /busy\s*internet/i, domain: 'busy.com.gh', bg: '#FFFFFF' },
  { match: /surfline/i, domain: 'surflinegh.com', bg: '#FFFFFF' },

  // Ghana Banks & Fintech
  { match: /zenith/i, domain: 'zenithbank.com.gh', bg: '#FFFFFF' },
  { match: /\bgcb\b/i, domain: 'gcbbank.com.gh', bg: '#FFFFFF' },
  { match: /ecobank/i, domain: 'ecobank.com', bg: '#FFFFFF' },
  { match: /stanbic/i, domain: 'stanbicbank.com.gh', bg: '#FFFFFF' },
  { match: /fidelity/i, domain: 'fidelitybank.com.gh', bg: '#FFFFFF' },
  { match: /absa/i, domain: 'absa.com.gh', bg: '#FFFFFF' },
  { match: /calbank|cal\s*bank/i, domain: 'calbank.net', bg: '#FFFFFF' },
  { match: /standard\s*chartered|stanchart/i, domain: 'sc.com', bg: '#FFFFFF' },
  { match: /hubtel/i, domain: 'hubtel.com', bg: '#FFFFFF' },
  { match: /paystack/i, domain: 'paystack.com', bg: '#FFFFFF' },

  // Streaming & Entertainment
  { match: /netflix/i, domain: 'netflix.com', bg: '#141414' },
  { match: /youtube/i, domain: 'youtube.com', bg: '#FFFFFF' },
  { match: /spotify/i, domain: 'spotify.com', bg: '#121212' },
  { match: /dstv|multichoice/i, domain: 'dstv.com', bg: '#FFFFFF' },
  { match: /gotv/i, domain: 'gotvafrica.com', bg: '#FFFFFF' },
  { match: /showmax/i, domain: 'showmax.com', bg: '#141414' },
  { match: /prime\s*video|amazon\s*prime/i, domain: 'primevideo.com', bg: '#0F171E' },
  { match: /amazon/i, domain: 'amazon.com', bg: '#FFFFFF' },
  { match: /disney/i, domain: 'disneyplus.com', bg: '#0D1B3E' },
  { match: /crunchyroll/i, domain: 'crunchyroll.com', bg: '#141414' },
  { match: /audible/i, domain: 'audible.com', bg: '#FFFFFF' },
  { match: /playstation|psn/i, domain: 'playstation.com', bg: '#FFFFFF' },
  { match: /xbox/i, domain: 'xbox.com', bg: '#107C10' },

  // AI, Cloud & Software
  { match: /openai|chatgpt/i, domain: 'openai.com', bg: '#FFFFFF' },
  { match: /anthropic|claude/i, domain: 'claude.ai', bg: '#FFFFFF' },
  { match: /perplexity/i, domain: 'perplexity.ai', bg: '#FFFFFF' },
  { match: /openrouter/i, domain: 'openrouter.ai', bg: '#FFFFFF' },
  { match: /cursor/i, domain: 'cursor.com', bg: '#141414' },
  { match: /apple|icloud/i, domain: 'apple.com', bg: '#FFFFFF' },
  { match: /google|gemini/i, domain: 'google.com', bg: '#FFFFFF' },
  { match: /microsoft|office\s*365|onedrive/i, domain: 'microsoft.com', bg: '#FFFFFF' },
  { match: /adobe/i, domain: 'adobe.com', bg: '#FFFFFF' },
  { match: /canva/i, domain: 'canva.com', bg: '#FFFFFF' },
  { match: /github/i, domain: 'github.com', bg: '#FFFFFF' },
  { match: /figma/i, domain: 'figma.com', bg: '#1E1E1E' },
  { match: /notion/i, domain: 'notion.so', bg: '#FFFFFF' },
  { match: /slack/i, domain: 'slack.com', bg: '#FFFFFF' },
  { match: /zoom/i, domain: 'zoom.us', bg: '#FFFFFF' },
  { match: /linkedin/i, domain: 'linkedin.com', bg: '#FFFFFF' },
  { match: /dropbox/i, domain: 'dropbox.com', bg: '#FFFFFF' },
  { match: /vercel/i, domain: 'vercel.com', bg: '#FFFFFF' },
  { match: /cloudflare/i, domain: 'cloudflare.com', bg: '#FFFFFF' },
  { match: /\baws\b/i, domain: 'aws.amazon.com', bg: '#FFFFFF' },
  { match: /digitalocean/i, domain: 'digitalocean.com', bg: '#FFFFFF' },
  { match: /linear/i, domain: 'linear.app', bg: '#141414' },
  { match: /twitter|\bx\s+premium\b/i, domain: 'x.com', bg: '#FFFFFF' },
  { match: /grammarly/i, domain: 'grammarly.com', bg: '#FFFFFF' },
  { match: /1password/i, domain: '1password.com', bg: '#FFFFFF' },
  { match: /nordvpn/i, domain: 'nordvpn.com', bg: '#FFFFFF' },
];

function resolveBrand(name = '') {
  for (const entry of BRAND_MAP) {
    if (entry.match.test(name)) {
      return entry;
    }
  }
  // If the merchant name itself contains a domain (e.g., "netflix.com", "canva.com")
  const domainMatch = name.match(/\b([a-z0-9-]+\.(?:com|net|org|io|ai|app|gh|co\.uk|tv|me))\b/i);
  if (domainMatch) {
    return { domain: domainMatch[1].toLowerCase(), bg: '#FFFFFF' };
  }
  return null;
}

const SIZE_CLASSES = {
  sm: 'w-8 h-8 rounded-lg text-[11px]',
  md: 'w-9 h-9 rounded-xl text-xs',
  lg: 'w-10 h-10 rounded-xl text-xs',
};

export default function BrandLogo({ name, category = 'Other', size = 'lg' }) {
  const [failed, setFailed] = useState(false);
  const brand = resolveBrand(name);
  const catStyle = CATEGORY_STYLES[category] || CATEGORY_STYLES.Other;
  const sizeCls = SIZE_CLASSES[size] || SIZE_CLASSES.lg;

  if (brand && !failed) {
    const logoUrl = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(
      brand.domain
    )}&sz=128`;

    return (
      <div
        className={`${sizeCls} flex items-center justify-center shrink-0 overflow-hidden border border-white/[0.12] p-1.5 shadow-sm`}
        style={{ backgroundColor: brand.bg || '#FFFFFF' }}
        title={name}
      >
        <img
          src={logoUrl}
          alt={name}
          loading="lazy"
          referrerPolicy="no-referrer"
          className="w-full h-full object-contain"
          onError={() => setFailed(true)}
          onLoad={(e) => {
            // Google returns a tiny 16x16 default globe when a domain has no favicon
            if (e.currentTarget.naturalWidth <= 16 && e.currentTarget.naturalHeight <= 16) {
              setFailed(true);
            }
          }}
        />
      </div>
    );
  }

  return (
    <div
      className={`${sizeCls} flex items-center justify-center font-bold shrink-0`}
      style={{
        backgroundColor: `${catStyle.color}1F`,
        color: catStyle.color,
        border: `1px solid ${catStyle.color}38`,
      }}
      title={name}
    >
      {getInitials(name)}
    </div>
  );
}
