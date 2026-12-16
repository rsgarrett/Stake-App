import type { RoleCurriculum } from "@/lib/training/regimen-types"
import {
  HANDBOOK_UPDATES,
  LIFE_HELP_ABUSE,
  PROTECTING_CHILDREN_TRAINING,
  handbookChapter,
  handbookSection,
} from "@/lib/training/curricula/shared-links"

/**
 * Stake presidency track.
 *
 * `steps` follow the General Handbook sections listed in `sources`.
 * `ourStake` describes how this stake works, mostly where the work is done in this app.
 */
export const STAKE_PRESIDENCY_CURRICULUM: RoleCurriculum = {
  key: "stake_presidency",
  slug: "stake-presidency",
  title: "Stake Presidency",
  shortTitle: "Stake Presidency",
  audience: "Stake president and counselors",
  intro:
    "The stake president holds the priesthood keys to lead the work of the Church in the stake. He and his counselors form a stake presidency. This track covers the recurring work and points to the Handbook for each part.",
  lessons: [
    {
      id: "sp-keys",
      title: "Keys and the four responsibilities",
      minutes: 3,
      why: "The stake president has four principal responsibilities. Because he holds priesthood keys, some of them are his alone. Being clear about keys prevents confusion with bishops and high councilors.",
      steps: [
        "Know the four: presiding high priest; leading God’s work of salvation and exaltation in the stake; common judge; overseeing records, finances, and properties.",
        "Know which duties are the stake president’s alone. If he is unable to perform them, a counselor may act in his place except as noted in the Handbook.",
        "Delegate. The Handbook names counselors, high councilors, stake organization leaders, the executive secretary, and the clerks.",
        "Teach by word and example that Church callings can be fulfilled without detracting from family responsibilities.",
        "Each quarter, read the Summary of Recent Updates as a presidency. Teach what changed to bishops and the high council.",
      ],
      sources: [
        handbookSection(6, "6.2", "Stake Presidency"),
        handbookSection(3, "3.4.1", "Priesthood Keys"),
        handbookSection(4, "4.2.5", "Delegate Responsibility and Ensure Accountability"),
        HANDBOOK_UPDATES,
      ],
    },
    {
      id: "sp-bishops",
      title: "Bishops",
      minutes: 3,
      why: "The stake presidency recommends bishops to the First Presidency through Leader and Clerk Resources. Only the stake president may submit the recommendation. With First Presidency approval, he calls, ordains, and sets apart a bishop, or releases one. He may not delegate these responsibilities.",
      steps: [
        "Meet with a new bishopric to instruct them soon after they are called.",
        "Keep instructing and encouraging each bishop in regular interviews.",
        "Instruct bishoprics in their responsibilities for Aaronic Priesthood holders and young women.",
        "Hold stake bishops’ council at least quarterly. It does not take the place of the regular interview with each bishop.",
      ],
      ourStake: [
        "Bishopric ministering visits and bishops’ council are on the Thursday schedule in the Meetings calendar.",
      ],
      sources: [
        handbookSection(6, "6.2.1.2", "Bishoprics"),
        handbookSection(30, "30.7", "Calling Bishops"),
        handbookSection(29, "29.3.10", "Stake Bishops’ Council Meeting"),
      ],
      appLink: { label: "Open Meetings", href: "/modules/meetings" },
    },
    {
      id: "sp-high-council",
      title: "The high council",
      minutes: 3,
      why: "The stake presidency calls 12 high priests to form the stake high council. High councilors act under the direction of the stake presidency. They do not hold stake keys.",
      steps: [
        "Assign a high councilor to each ward and to each elders quorum.",
        "Give each assignment in clear words. Ask for a report.",
        "Decide how often high councilors speak in sacrament meeting. It is not necessary every month.",
        "Use the Chart of Callings to see which callings a high councilor may extend or set apart.",
      ],
      ourStake: [
        "High councilors submit a weekly Return and Report in the app. Read each one and reply there.",
        "A member of the presidency oversees each stewardship. The Return and Report page can be filtered by stewardship.",
        "New high councilors start with the High Council 101 track.",
      ],
      sources: [
        handbookSection(6, "6.5", "High Council"),
        handbookSection(6, "6.5.1", "Represent the Stake Presidency"),
        handbookSection(30, "30.8", "Chart of Callings"),
      ],
      appLink: { label: "Open Return and Report", href: "/modules/leadership/hc-communication" },
    },
    {
      id: "sp-councils",
      title: "Councils that seek revelation",
      minutes: 3,
      why: "The primary purpose of councils is to help members work together in seeking divine guidance about matters that will bless individuals and families.",
      steps: [
        "Let council members know the matters for discussion in advance.",
        "Listen more than you talk. Sharing your view too early can hold back others.",
        "In a council of women and men, seek insights and ideas from both.",
        "If unsettled feelings remain about an important decision, you may wait for another meeting.",
        "End with assignments and ask for reports. Do not overburden individuals.",
      ],
      ourStake: [
        "Agendas are kept in the app. Council members can read them and add to them before the meeting.",
        "Stake presidency meeting plans the next high council, stake council, and coordinating council agendas.",
        "Stake presidency meeting, high council meeting, and stake council open with the stake vision and a short Handbook training. Who trains rotates on the agenda.",
      ],
      sources: [
        handbookSection(4, "4.4", "Principles of Effective Councils"),
        handbookSection(29, "29.3.5", "Stake Presidency Meeting"),
        handbookSection(29, "29.3.6", "High Council Meeting"),
        handbookSection(29, "29.3.7", "Stake Council Meeting"),
      ],
      appLink: { label: "Open Meetings", href: "/modules/meetings" },
    },
    {
      id: "sp-callings",
      title: "Callings and releases",
      minutes: 3,
      why: "Callings and releases are sacred. Some callings the stake president extends himself. Others he may assign to his counselors and high councilors.",
      steps: [
        "Know the callings the stake president personally extends. They are listed in 6.2.1.5.",
        "Check the Chart of Callings for who recommends, approves, sustains, and sets apart.",
        "Keep proposed callings and releases confidential.",
        "Give all members opportunities to serve. Calling the same people repeatedly can overburden them and their families.",
      ],
      ourStake: [
        "Stake callings are tracked in Callings in the app, from the first name to set apart.",
        "Bishops and others can submit a name with the calling submission form link. They do not need a login.",
      ],
      sources: [
        handbookSection(6, "6.2.1.5", "Callings and Releases"),
        handbookSection(30, "30.8", "Chart of Callings"),
        handbookSection(30, "30.1.4", "Confidentiality"),
        handbookSection(4, "4.2.6", "Prepare Others to Be Leaders and Teachers"),
      ],
      appLink: { label: "Open Callings", href: "/modules/leadership" },
    },
    {
      id: "sp-interviews",
      title: "Interviews and the common judge",
      minutes: 3,
      why: "The stake president is the common judge in the stake. Some interviews only he can conduct. Others he may assign to a counselor.",
      steps: [
        "Use the table in 31.2.2 to see who can conduct each interview.",
        "Follow the guiding principles in 31.1. Prepare spiritually, help the member feel God’s love, ask inspired questions, and listen carefully.",
        "Keep confidences, including after you are released.",
        "For serious sins, follow chapter 32. A bishop needs the stake president’s approval before he holds a membership council.",
      ],
      sources: [
        handbookSection(6, "6.2.3", "Common Judge"),
        handbookSection(31, "31.1", "Guiding Principles"),
        handbookSection(31, "31.2.2", "Types of Interviews"),
        handbookChapter(32),
      ],
      appLink: { label: "Open Interviews", href: "/modules/interviews" },
    },
    {
      id: "sp-abuse",
      title: "Abuse: prevent and respond",
      minutes: 3,
      why: "The Church’s position is that abuse cannot be tolerated in any form. The first and immediate responsibility of Church leaders is to help those who have been abused and to protect vulnerable persons from future abuse.",
      steps: [
        "Promptly call the abuse help line about every situation in which a person may have been abused or is at risk of being abused. United States and Canada: 1-801-240-1911. Other numbers are in 38.6.2.1.",
        "See that every bishop knows to call the help line and to notify you.",
        "Complete children and youth protection training within one month of being sustained. Repeat it every three years. Council members are to complete it too.",
        "In stake council, regularly review Church policies and guidelines on preventing and responding to abuse.",
      ],
      sources: [
        handbookSection(38, "38.6.2", "Abuse"),
        handbookSection(38, "38.6.2.1", "Abuse Help Line"),
        handbookSection(38, "38.6.2.6", "Stake and Ward Councils"),
        PROTECTING_CHILDREN_TRAINING,
        LIFE_HELP_ABUSE,
      ],
    },
    {
      id: "sp-work",
      title: "The work across the stake",
      minutes: 3,
      why: "The stake president leads God’s work of salvation and exaltation in the stake. Stake goals should serve people coming unto Christ, not programs for their own sake.",
      steps: [
        "Oversee missionary work and efforts to strengthen new members.",
        "Oversee temple and family history work.",
        "Lead efforts to care for those in need. Teach bishops how to properly provide Church assistance.",
        "Work through bishops and ward councils. Measure progress by people prepared and ordinances completed, not by activity count alone.",
      ],
      sources: [
        handbookSection(6, "6.2.2", "Leading God’s Work of Salvation and Exaltation in the Stake"),
        handbookSection(23, "23.5", "Stake Leaders"),
        handbookSection(25, "25.3", "Stake Leaders"),
        handbookSection(22, "22.9", "Roles of Stake Leaders"),
      ],
    },
    {
      id: "sp-records-finances",
      title: "Records, finances, and audits",
      minutes: 2,
      why: "The stake president oversees records, finances, and properties in the stake. He may assign much of the work with records and finances to his counselors and clerks.",
      steps: [
        "Appoint a stake audit committee. One of the counselors is chairman.",
        "Stake auditors audit stake and ward financial records twice each year. Review every audit and see that exceptions are promptly corrected.",
        "Assign a high councilor to be the stake building representative.",
      ],
      sources: [
        handbookSection(6, "6.2.4", "Records, Finances, and Properties"),
        handbookSection(34, "34.7", "Audits"),
        handbookChapter(33),
      ],
    },
  ],
}
