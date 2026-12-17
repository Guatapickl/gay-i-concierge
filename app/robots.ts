import type { MetadataRoute } from 'next';
export default function robots(): MetadataRoute.Robots {
  return {rules:{userAgent:'*',allow:['/','/privacy-policy','/terms-of-use','/accessibility'],disallow:['/api/','/auth/','/profile','/show-and-tell','/chat','/hub','/community','/feed','/announcements','/dates','/agenda','/robot','/alerts']},sitemap:'https://gayiclub.com/sitemap.xml'};
}
