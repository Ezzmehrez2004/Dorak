// The word دورك for dark backgrounds. The last letter is a barber chair with a customer in it.
export default function Logo({ className }) {
  return (
    <svg className={className} viewBox="16 12 418 206" role="img" aria-label="دورك" xmlns="http://www.w3.org/2000/svg">
      <g fill="none" stroke="#fff" strokeWidth="24">
        <path d="M164 30L146 158H40V122" strokeLinejoin="round" />
        <path d="M242 98L236 150Q230 190 190 196" />
        <circle cx="300" cy="126" r="25" />
        <path d="M325 126C325 168 308 190 266 196" />
        <path d="M392 84L410 158H350" strokeLinejoin="round" />
      </g>
      <g fill="#2CC4C4">
        <circle cx="121" cy="46" r="16" />
        <path d="M127 72H109Q97 101 63 118V133H118Z" stroke="#2CC4C4" strokeWidth="5" strokeLinejoin="round" />
      </g>
    </svg>
  );
}
