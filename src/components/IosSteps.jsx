import { useLang } from "../i18n/LangContext.jsx";

// iPhone has no install button for sites, so show the three taps it needs.
export default function IosSteps({ steps }) {
  const { t } = useLang();
  return (
    <ol className="dk-steps">
      {steps.map((key) => (
        <li key={key}>
          {t(key)}
          {key === "ios1" && (
            <svg className="dk-share" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 15V3M8 7l4-4 4 4M7 11H5v10h14V11h-2" />
            </svg>
          )}
        </li>
      ))}
    </ol>
  );
}
