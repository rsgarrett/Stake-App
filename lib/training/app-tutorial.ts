/**
 * "Using the Stake App" — the getting-started guide for people new to the app.
 *
 * ALL of the tutorial wording lives in this one file. To change what people
 * read, edit the text below. Nothing else needs to change.
 *
 * Each section has:
 *   id        A short name used to remember who has tapped "Got it".
 *             Do not change an id once people have started using the guide,
 *             or their check mark for that section is lost.
 *   title     The heading.
 *   forWho    One short line saying who the section is for.
 *   audience  Who sees the section in their main list (see below).
 *   steps     Two to five short sentences.
 *   link      The "Open it" button. Leave it out when there is no screen to open.
 *   moreLinks Extra buttons shown after "Open it" (optional).
 *
 * audience:
 *   "everyone"        Everyone with a login.
 *   "callings"        Everyone who can open Callings (not high councilors).
 *   "interviews"      Everyone who can open Interviews (not high councilors).
 *   "login_managers"  Stake president, counselors, clerks and executive secretaries.
 * Sections a person is not in the audience for are still shown to them,
 * lower on the page, under "Everything else".
 *
 * Sections appear in the order they are written here.
 */

export type TutorialAudience = "everyone" | "callings" | "interviews" | "login_managers"

export type TutorialLink = {
  label: string
  href: string
}

export type TutorialSection = {
  id: string
  title: string
  forWho: string
  audience: TutorialAudience
  steps: string[]
  link?: TutorialLink
  moreLinks?: TutorialLink[]
}

export type AppTutorial = {
  title: string
  /** Shown on the training page card and at the top of the guide. */
  summary: string
  /** Shown under the title of the guide. */
  intro: string
  /** Shown when every section in a person's main list is checked off. */
  finished: string
  sections: TutorialSection[]
}

export const APP_TUTORIAL: AppTutorial = {
  title: "Using the Stake App",
  summary: "A five-minute guide for anyone new to the app.",
  intro:
    "Read each part, try the screen, then tap Got it. You can stop and come back. Your place is saved.",
  finished: "You have finished the guide. Come back any time for a refresher.",
  sections: [
    {
      id: "phone",
      title: "Put the app on your phone",
      forWho: "Everyone",
      audience: "everyone",
      steps: [
        "iPhone or iPad: open the app in Safari. Tap the Share button. Then tap Add to Home Screen.",
        "Android: open the app in Chrome. Tap the three dots. Then tap Add to Home screen or Install app.",
        "Open the Stake App from its new icon and sign in. From then on it opens like any other app.",
      ],
    },
    {
      id: "my-week",
      title: "My Week",
      forWho: "Everyone",
      audience: "everyone",
      steps: [
        "My Week is the home screen. It is the first item in the menu.",
        "It shows your upcoming meetings and your open assignments.",
        "It shows anything you have been asked to do in an upcoming meeting, such as a prayer, a training or conducting.",
        "It also shows callings waiting on you and your interviews.",
      ],
      link: { label: "Open My Week", href: "/dashboard" },
    },
    {
      id: "meetings",
      title: "Meetings",
      forWho: "Everyone",
      audience: "everyone",
      steps: [
        "Meetings shows the calendar.",
        "Tap a day to see its list.",
        "Tap a meeting to open its agenda.",
        "Everyone can type in the agenda at the same time. It saves by itself.",
      ],
      link: { label: "Open Meetings", href: "/modules/meetings" },
    },
    {
      id: "before-council",
      title: "Before a council meeting",
      forWho: "Everyone who sits in a council",
      audience: "everyone",
      steps: [
        "Open the meeting’s agenda and look for “Before the meeting”.",
        "It gathers the calendar, reports and open assignments in one place.",
        "Read it ahead of time so the meeting can be spent counseling together.",
        "Tap “Suggest a topic” to propose something for the council to counsel about.",
      ],
      link: { label: "Open Meetings", href: "/modules/meetings" },
    },
    {
      id: "assignments",
      title: "Assignments",
      forWho: "Everyone",
      audience: "everyone",
      steps: [
        "Every assignment made in a meeting goes on one list.",
        "It stays on the list until it is marked done.",
        "It shows up on the next agenda of that meeting by itself.",
      ],
      link: { label: "Open Assignments", href: "/modules/assignments" },
    },
    {
      id: "callings",
      title: "Callings",
      forWho: "Everyone except high councilors",
      audience: "callings",
      steps: [
        "Names move across the board from consideration to set apart.",
        "Each card shows how long it has been waiting and who has the next step.",
        "The last list is “Enter in LCR”. It is for the clerk.",
        "A Sunday business sheet for each ward can be printed or emailed.",
        "Bishops can submit a name with the calling submission form link.",
      ],
      link: { label: "Open Callings", href: "/modules/leadership" },
      moreLinks: [{ label: "Open the business sheet", href: "/modules/leadership/business-sheet" }],
    },
    {
      id: "return-and-report",
      title: "Return and Report",
      forWho: "High councilors. The stake presidency answers here.",
      audience: "everyone",
      steps: [
        "High councilors: submit your weekly report here.",
        "The stake presidency responds on the same page.",
        "You can also get here from Communication.",
      ],
      link: { label: "Open Return and Report", href: "/modules/leadership/hc-communication" },
    },
    {
      id: "conferences",
      title: "Conferences",
      forWho: "Everyone who helps plan or conduct a conference",
      audience: "everyone",
      steps: [
        "Each conference has its sessions and program. Conducting sheets can be printed or opened in Word.",
        "The Checklist tab gives each task an owner and a date. Late tasks show in red.",
        "The Stake Business tab lists who to sustain and release, taken from the calling tracker.",
        "A new conference can start from a previous one, with the names and topics left blank.",
        "While conducting, tap Live clock on a session to see whether you are ahead or behind.",
      ],
      link: { label: "Open Conferences", href: "/modules/conferences" },
    },
    {
      id: "interviews",
      title: "Interviews",
      forWho: "Everyone except high councilors",
      audience: "interviews",
      steps: [
        "Schedule interviews.",
        "See who is due for a regular visit with the presidency.",
        "Post open times that people can book from a link.",
        "Follow each prospective missionary on the Mission Ready checklist.",
      ],
      link: { label: "Open Interviews", href: "/modules/interviews" },
    },
    {
      id: "reminders",
      title: "Reminders",
      forWho: "Everyone",
      audience: "everyone",
      steps: [
        "When email reminders are switched on, the app emails you a day or two before a council or presidency meeting, with a link to the agenda.",
        "Once a week it also sends your open assignments.",
        "Nothing is sent when there is nothing to say.",
        "To stop them, open Settings, or tap “Stop these emails” at the bottom of any reminder.",
      ],
      link: { label: "Open Settings", href: "/settings" },
    },
    {
      id: "settings",
      title: "Settings",
      forWho: "Stake president, counselors, clerks and executive secretaries",
      audience: "login_managers",
      steps: [
        "Settings shows who has a login.",
        "When someone cannot sign in, you can reset their access there.",
        "Set a new password for them, or send them a new sign-in link.",
      ],
      link: { label: "Open Settings", href: "/settings" },
    },
    {
      id: "signing-in",
      title: "Signing in and getting help",
      forWho: "Everyone",
      audience: "everyone",
      steps: [
        "Sign in at the app’s login page with your own email.",
        "Forgot your password? Tap Forgot password, enter your email, then type the 6-digit code from your email and choose a new password.",
        "You can also sign in with an email code instead of a password. If a code does not arrive, ask a stake administrator for a new sign-in link.",
        "To change a password you already know, open Settings and use Change my password.",
        "Still stuck? The stake president, a counselor, the clerk or the executive secretary can reset your password or send you a new sign-in link from Settings.",
      ],
    },
  ],
}
