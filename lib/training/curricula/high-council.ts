import type { RoleCurriculum } from "@/lib/training/regimen-types"
import {
  LIFE_HELP_ABUSE,
  PROTECTING_CHILDREN_TRAINING,
  handbookChapter,
  handbookSection,
} from "@/lib/training/curricula/shared-links"

/**
 * High Council 101.
 *
 * `steps` follow the General Handbook sections listed in `sources`.
 * `ourStake` is this stake's own practice, taken from the stake presidency's
 * High Council 101 orientation. Keep that wording unless the presidency changes it.
 */
export const HIGH_COUNCIL_CURRICULUM: RoleCurriculum = {
  key: "high_council",
  slug: "high-council",
  title: "High Council 101",
  shortTitle: "High Council",
  audience: "Stake high councilors",
  intro:
    "You were called because of your testimony and prior faithful service. This track lines you up with the stake presidency before you represent them in the wards.",
  lessons: [
    {
      id: "hc-represent",
      title: "You represent the stake presidency",
      minutes: 3,
      why: "High councilors are called by the stake presidency and act under their direction. You do not hold stake keys. Your influence comes from faithfulness, assignment, and unity with the presidency, not from independent authority over wards.",
      steps: [
        "Read Handbook 6.5. It is the high council’s own section, and it is short.",
        "Confirm your ward and organization assignments with the stake presidency.",
        "Counsel with the stake presidency and sustain their decisions on ordinations and callings.",
        "Ask clarifying questions privately. Speak as one voice publicly after decisions are made.",
      ],
      ourStake: [
        "Members know you serve on the high council. Your kindness and integrity matter in every setting.",
      ],
      sources: [
        handbookSection(6, "6.5", "High Council"),
        handbookSection(6, "6.5.1", "Represent the Stake Presidency"),
        handbookSection(3, "3.4.1", "Priesthood Keys"),
      ],
    },
    {
      id: "hc-ward",
      title: "Your assigned ward and its bishop",
      minutes: 3,
      why: "The stake presidency assigns a high councilor to each ward. The bishop holds the keys for his ward. You support him. You do not preside over him.",
      steps: [
        "Meet the bishop regularly, not only in a crisis. Ask how you can help and what he expects.",
        "Attend bishopric meeting and ward council when you are invited or assigned.",
        "Praise publicly. Counsel privately.",
        "If you and a bishop disagree, do not lobby members. Counsel with him privately and involve the stake presidency when needed.",
      ],
      ourStake: [
        "Think of yourself as a trusted “third counselor” and resource to the bishop.",
        "Be first on the ward council agenda with stake updates.",
        "Attend sacrament meeting in your assigned ward most Sundays. On fast Sunday, attend your home ward unless directed otherwise.",
        "Sit with the bishopric on the stand when you are assigned there. When a member of the stake presidency attends, he typically sits next to the bishop.",
        "Attend ward activities with your spouse when possible.",
      ],
      sources: [
        handbookSection(6, "6.5.1", "Represent the Stake Presidency"),
        handbookSection(7, "7.1", "The Bishop and His Counselors"),
      ],
    },
    {
      id: "hc-report",
      title: "Return and report",
      minutes: 3,
      why: "The Savior gave His disciples assignments and let them account for their work. The stake presidency and high council use the same pattern. Expect clarity, follow-through, and honest updates.",
      steps: [
        "When you commit to something in council, own it and report progress.",
        "Ask clarifying questions. That is a strength, not a weakness.",
        "When you delegate to ward leaders, check in regularly. Encourage and support without micromanaging.",
        "Report bad news early. Say what was done, what you learned, and what you recommend next.",
      ],
      ourStake: [
        "Submit your weekly report in the app. It asks for the meetings you attended, the work in your stewardship, and the follow-up you need from the stake presidency.",
        "The stake presidency replies on the same page.",
        "In high council meeting, be ready to say how your stewardship helps further the vision of the stake.",
        "Block 20 minutes on Friday to review your notes from Thursday. Pick one action for the week.",
      ],
      sources: [
        handbookSection(4, "4.2.5", "Delegate Responsibility and Ensure Accountability"),
        handbookSection(4, "4.4.5", "Action and Accountability"),
      ],
      appLink: { label: "Open Return and Report", href: "/modules/leadership/hc-communication" },
    },
    {
      id: "hc-meetings",
      title: "Meetings: come prepared",
      minutes: 3,
      why: "Council members do most of their work before and after the meeting. Leaders share the matters for discussion in advance so you can come ready to counsel.",
      steps: [
        "Read the agenda before you come. You may be asked to discuss a specific item.",
        "Prepare spiritually. Then take part. Your inspiration can change the direction for good.",
        "Take your own notes. The clerk keeps minutes, but the Spirit may prompt you with action items of your own.",
        "When an item seems unrelated to you, ask: Does this apply to me? Does it apply to my assigned ward or organization?",
        "Do not neglect your own needs and the needs of your family.",
      ],
      ourStake: [
        "Your meetings are high council meeting and stake council, plus the stake youth or adult leadership committee if you are assigned. Dates and times are on the Meetings calendar in this app.",
        "Prayers and the short Handbook training rotate. The agenda shows when it is your turn.",
        "Watch email, texts, and Living app Circles before meetings.",
        "Priorities from area training: (1) God, (2) spouse if married, (3) children, (4) providing for family, (5) calling.",
        "When conflicts stack up, counsel early with the stake presidency.",
      ],
      sources: [
        handbookSection(29, "29.3.6", "High Council Meeting"),
        handbookSection(29, "29.3.7", "Stake Council Meeting"),
        handbookSection(4, "4.4.2", "Preparation for Council Meetings"),
        handbookSection(4, "4.0", "Introduction"),
      ],
      appLink: { label: "Open Meetings", href: "/modules/meetings" },
    },
    {
      id: "hc-confidences",
      title: "Keeping confidences",
      minutes: 2,
      why: "You will learn strengths, struggles, and sensitive needs. Bishops and members will only be open with you if you keep confidences.",
      steps: [
        "Do not share personal information outside the council unless it is needed to fulfill an assignment from the council leader.",
        "Keep proposed callings and releases confidential until they are announced.",
        "Do not share confidential information with anyone, including your spouse, unless the member gives permission. This still applies after you are released.",
        "Never gossip about ward or member situations.",
      ],
      ourStake: [
        "Calling discussions (approved, declined, or not yet sustained) are never casual conversation.",
        "You may share spiritual experiences with your spouse, but not confidential council or calling information. There is no “pillow talk” exception.",
      ],
      sources: [
        handbookSection(4, "4.4.6", "Confidentiality"),
        handbookSection(30, "30.1.4", "Confidentiality"),
        handbookSection(31, "31.1.4", "Help the Member Feel Comfortable and Safe"),
      ],
    },
    {
      id: "hc-speaking",
      title: "Speaking in sacrament meeting",
      minutes: 2,
      why: "The stake presidency may assign high councilors to represent them by speaking in sacrament meeting. The stake presidency decides how often.",
      steps: [
        "Bear testimony of Jesus Christ and teach His gospel using the scriptures.",
        "Keep to the time you are given. If time is short, testify of Christ, invite one simple act of covenant keeping, and sit down.",
      ],
      ourStake: [
        "Plan on roughly six sacrament talks per year across assigned wards.",
        "Deliver the assigned topic. Always close by testifying of Christ and His Atonement.",
        "Smile. Let members get to know you.",
        "Drop the phrase “dry council” from your vocabulary.",
      ],
      sources: [
        handbookSection(6, "6.5.1", "Represent the Stake Presidency"),
        handbookSection(29, "29.2.1.4", "Selecting Speakers"),
      ],
    },
    {
      id: "hc-extend-calling",
      title: "Extending a calling",
      minutes: 4,
      why: "The stake presidency may authorize you to issue some callings. Receiving a call should be a meaningful spiritual experience for the member. Callings are not extended in a casual manner.",
      steps: [
        "Know the calling before you go: its purpose, meetings, and time commitment.",
        "If the member is married, invite the spouse to be present.",
        "Explain that the calling has come from the Lord. Give the member time to pray about it if needed.",
        "Tell the member who will provide training and who to report to.",
        "If the calling includes working with children or youth, explain that protection training is to be completed within one month of being sustained.",
      ],
      ourStake: [
        "Prepare with prayer. Ask the member to open the visit with prayer.",
        "Begin conversationally: work, children, life. Then explain that the name was discussed and prayed over with the stake presidency and high council.",
        "Ask if the member will accept and if the spouse will support.",
        "If they decline, show increased love. Turning down a call is not sin. Seek to understand their concerns.",
        "Ask them to keep the call confidential until sustained. Close with testimony and prayer.",
        "Tell the stake clerk when the call is extended, so the sustaining can be prepared.",
      ],
      sources: [
        handbookSection(30, "30.2", "Extending a Calling"),
        handbookSection(30, "30.8", "Chart of Callings"),
      ],
    },
    {
      id: "hc-release-set-apart",
      title: "Extending a release and setting apart",
      minutes: 2,
      why: "A release is a chance to express gratitude and to acknowledge God’s hand in the member’s service. The member hears it from a leader in person before it is announced.",
      steps: [
        "Meet with the member personally before the release is announced publicly.",
        "Express gratitude. You may invite the member to share what he or she has learned by serving.",
        "Setting apart generally happens after the member is sustained and before he or she begins serving.",
      ],
      ourStake: [
        "Invite the spouse when you schedule the visit. Ask the spouse how the calling affected their home.",
        "Invite the member to reflect on how the calling strengthened their testimony of the Savior.",
        "Bear testimony of Christ and His restored gospel. Close with prayer.",
        "Schedule the setting apart with family present and another priesthood holder to witness.",
        "Tell the stake clerk again after the member is set apart.",
      ],
      sources: [
        handbookSection(30, "30.6", "Releasing Members from Callings"),
        handbookSection(30, "30.4", "Setting Apart Members to Serve in Callings"),
      ],
    },
    {
      id: "hc-stewardship",
      title: "Your stewardship",
      minutes: 3,
      why: "All high councilors serve on the stake council. The stake presidency also gives high councilors other assignments, such as an elders quorum, a stake organization, or missionary work and temple and family history work.",
      steps: [
        "Learn the Handbook chapter for the organization you are assigned to. Be a coach, not a critic.",
        "If you are assigned to an elders quorum, instruct a newly called presidency from Handbook chapters 1–4 and 8. Meet regularly with quorum leaders.",
        "Work through bishops and organization presidencies, not around them.",
        "Stake activities should supplement ward activities, not compete with them.",
      ],
      ourStake: [
        "Typically seven high councilors are paired with specific wards. Five carry organization portfolios: elders quorum, missionaries, temple and family history, stake Young Men, and stake Sunday School. Exact assignments follow the stake president.",
        "A member of the stake presidency oversees each stewardship. Ask him when you are unsure what is expected.",
        "Good questions to ask early: What is the procedure for suggesting stake callings? What is my role on my assigned ward council, and with the elders quorum president? How do budget approvals and reimbursements work here?",
        "If you are called to the stake audit committee, complete the training before audits.",
      ],
      sources: [
        handbookSection(6, "6.5.1", "Represent the Stake Presidency"),
        handbookSection(6, "6.5.2", "Serve on Stake Councils and Committees"),
        handbookSection(6, "6.5.3", "Serve as Stake Organization Leaders"),
        handbookChapter(8),
      ],
    },
    {
      id: "hc-protect",
      title: "Protect children and youth",
      minutes: 3,
      why: "The Church’s position is that abuse cannot be tolerated in any form. Stake council members are to complete children and youth protection training.",
      steps: [
        "Complete the training within one month of being sustained. Repeat it every three years. It takes about 30 minutes online.",
        "At least two adults must be present at all Church activities attended by children and youth.",
        "If you become aware of abuse, report it to civil authorities and counsel with the bishop.",
        "If a member confides in you, listen with love. Do not promise secrecy that the law or the Handbook cannot support. Help the person reach the bishop or stake president right away.",
      ],
      sources: [
        handbookSection(38, "38.6.2", "Abuse"),
        handbookSection(38, "38.6.2.6", "Stake and Ward Councils"),
        handbookSection(20, "20.7.1", "Adult Supervision"),
        PROTECTING_CHILDREN_TRAINING,
        LIFE_HELP_ABUSE,
      ],
    },
  ],
}
