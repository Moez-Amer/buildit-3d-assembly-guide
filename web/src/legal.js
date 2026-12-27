// Privacy notice and imprint. DRAFTS: the parts in [brackets] must be filled in, and both texts checked by a lawyer,
// before the site goes public.
const DRAFT = '<p class="draft">Draft. Not yet checked by a lawyer.</p>';

const PAGES = {
  privacy: `<h1 class="h1s">Privacy notice</h1>${DRAFT}
    <p>Buildit is a student course project. This notice explains what it stores about you, why, and what you can do about it.</p>
    <h2>Who is responsible</h2>
    <p>[Name]<br>[Address]<br>[Email address]</p>
    <h2>What we store</h2>
    <ul>
      <li><b>Your email address</b>, when you create an account, so we can send you sign-in links.</li>
      <li><b>Sign-in data</b>: when you last signed in, and your active sessions. Sign-in links and sessions are stored only in a scrambled form (a hash).</li>
      <li><b>Your guides and the manual pages you upload</b> (photos, videos turned into pictures, or PDFs), so you can open your guides again and compare each step with the original page.</li>
      <li><b>Your questions</b> in the "Stuck on this step?" box are sent to the AI model to get an answer. We do not keep them.</li>
      <li><b>Your ratings</b> of guides (stars and an optional comment), so we can see which guides are hard to follow. Your team sees them without your email address. Everyone who can open the guide sees how many people rated it and the average, never who rated it or the comments.</li>
    </ul>
    <p><b>Our team can look at your guides and the pages you upload</b>, to find mistakes in the guides and make the app read manuals better (our legitimate interest in a working service, Art. 6(1)(f) GDPR). Only named team members can, they can only look (never change or delete), and every time one of them opens your guide or its pages it is recorded: who, which guide and when. You can ask us for that record, and you can object: write to us and we will not look at your scans. Uploaded photos may show part of your home; take them so they show only the page.</p>
    <p>We use these data only to provide Buildit to you (Art. 6(1)(b) GDPR). We do not pass them on for any other purpose and do not use them for advertising.</p>
    <p>Fonts and all other files of the website come from our own server; your browser does not contact other companies when you open Buildit.</p>
    <p><b>Read aloud</b> uses the voices of your own device. Some browsers only have an online voice, which sends the text of each step to the company that makes the voice. We use such a voice only after you say yes; turning "Read aloud" off takes that back.</p>
    <h2>Who else handles your data</h2>
    <ul>
      <li><b>AI model provider</b> (OpenRouter, USA, which passes them to the company that runs the model): reads the manual pages you upload and answers your questions.</li>
      <li><b>Email delivery</b> (Resend, USA): sends the sign-in links.</li>
      <li><b>Hosting</b> (Hetzner, Germany): runs the server where your account and guides are stored.</li>
      <li><b>Database</b> (Supabase, USA): stores your guides and ratings; deleted with them.</li>
    </ul>
    <h2>Cookies and storage on your device</h2>
    <p>Buildit sets one cookie, only when you sign in, to keep you signed in. It is needed for the service, so we do not ask for consent. There are no tracking or advertising cookies. Your browser also remembers a few settings (the screen size calibration, the last step you opened, and whether steps are read aloud); these stay on your device.</p>
    <h2>How long we keep data</h2>
    <p>Sign-in links expire after 15 minutes, sessions after 30 days. Your guides, pages, ratings and the AI model's replies for them are kept until you delete the guide or your account; then they are deleted from our server and from the database. Server logs are deleted after 14 days.</p>
    <h2>Your rights</h2>
    <p>You can ask to see, correct, export or delete your data, object to how it is used, and complain to a data protection authority. You can delete your guides, and your whole account, yourself at any time: open the account menu (the round button at the top right) and choose "Delete account". For anything else, write to [email address].</p>`,
  imprint: `<h1 class="h1s">Imprint</h1>${DRAFT}
    <p>Information according to § 5 DDG</p>
    <p>[Full name]<br>[Street and number]<br>[Postcode and city]<br>Germany</p>
    <h2>Contact</h2>
    <p>Email: [email address]</p>
    <h2>Responsible for the content</h2>
    <p>[Full name, address as above]</p>
    <p class="muted">Buildit is a student course project. It is independent and not connected with any furniture brand or shop. Product names belong to their owners and are used only to say which manual a guide is for.</p>`,
};

export function legalPage(name) { return PAGES[name] || null; }
