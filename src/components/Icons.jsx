// Plain line icons, drawn in the text color. Always beside or labelled by words.
const icon = (paths) =>
  function Icon() {
    return (
      <svg className="dk-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        {paths}
      </svg>
    );
  };

export const ChatIcon = icon(<path d="M4 5h16v11H10l-5 4v-4H4zM8 9h8M8 12h5" />);
export const PhoneIcon = icon(<path d="M6 3h3l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v3a3 3 0 0 1-3 3A15 15 0 0 1 3 6a3 3 0 0 1 3-3z" />);
