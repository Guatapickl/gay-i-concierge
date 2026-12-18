import type { Metadata } from 'next';
export const metadata: Metadata = {title:"Your profile",description:"Edit your display name, work, tools, links and communication preferences.",alternates:{canonical:'https://gayiclub.com/profile'},robots:{index:false,follow:false}};
export default function Layout({children}:{children:React.ReactNode}){return children;}
