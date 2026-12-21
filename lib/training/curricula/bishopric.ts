import type { RoleCurriculum } from "@/lib/training/regimen-types"
import {
  LIFE_HELP_ABUSE,
  PROTECTING_CHILDREN_TRAINING,
  handbookChapter,
  handbookSection,
} from "@/lib/training/curricula/shared-links"
import { PUBLIC_RECOMMEND_PATH } from "@/lib/callings/recommend-links"

/**
 * Bishopric track.
 *
 * `steps` follow the General Handbook sections listed in `sources`.
 * `ourStake` describes how bishoprics work with this stake.
 */
export const BISHOPRIC_CURRICULUM: RoleCurriculum = {
  key: "bishopric",
  slug: "bishopric",
  title: "Bishopric",
  shortTitle: "Bishopric",
  audience: "Bishops and counselors",
  intro:
    "The bishop holds the priesthood keys to lead the work of the Church in the ward. He and his counselors form a bishopric and receive guidance from the stake presidency. This track covers the recurring work and points to the Handbook for each part.",
  lessons: [
    {
      id: "bp-responsibilities",
      title: "The bishop’s five responsibilities",
      minutes: 3,
      why: "Because the bishop holds priesthood keys, some responsibilities are his alone. His foremost responsibility is to the rising generation in the ward. To concentrate on it, he delegates many assignments.",
      steps: [
        "Know the five: presiding high priest; president of the Aaronic Priesthood; common judge; coordinating God’s work of salvation and exaltation in the ward; overseeing records, finances, and the meetinghouse.",
        "Delegate to counselors, clerks, the executive secretary, and quorum and organization leaders.",
        "As a bishopric, list which recurring duties each counselor owns.",
        "Do not neglect your own needs and the needs of your family.",
      ],
      sources: [
        handbookSection(7, "7.1", "The Bishop and His Counselors"),
        handbookSection(4, "4.2.5", "Delegate Responsibility and Ensure Accountability"),
        handbookSection(4, "4.0", "Introduction"),
      ],
    },
    {
      id: "bp-meetings",
      title: "Bishopric meeting, ward council, and sacrament meeting",
      minutes: 3,
      why: "The bishopric counsels and decides in bishopric meeting. The bishop leads the ward council to coordinate God’s work in the ward. The bishopric plans sacrament meeting.",
      steps: [
        "Hold bishopric meeting, usually weekly. Give special attention to Aaronic Priesthood holders and young women.",
        "In ward council, give priority to what is most needed to bless individuals and families. Keep private information confidential.",
        "Listen more than you talk. Then decide, or wait for more guidance.",
        "Invite sacrament meeting speakers well in advance. Speakers bear testimony of Jesus Christ and teach His gospel using the scriptures.",
      ],
      sources: [
        handbookSection(29, "29.2.4", "Bishopric Meeting"),
        handbookSection(29, "29.2.5", "Ward Council Meeting"),
        handbookSection(29, "29.2.1", "Sacrament Meeting"),
        handbookSection(4, "4.4", "Principles of Effective Councils"),
      ],
    },
    {
      id: "bp-youth",
      title: "The rising generation",
      minutes: 3,
      why: "The bishop is president of the Aaronic Priesthood in the ward. His counselors assist him. The bishop’s foremost responsibility is to help the rising generation in his ward progress spiritually.",
      steps: [
        "The bishop is president of the priests quorum. The first counselor has responsibility for the teachers quorum. The second counselor has responsibility for the deacons quorum.",
        "The bishop counsels with the ward Young Women president himself. He does not delegate this.",
        "Meet with each youth twice a year. At least one of these meetings each year is with the bishop.",
        "Support parents in teaching youth.",
      ],
      sources: [
        handbookSection(7, "7.1.2", "President of the Aaronic Priesthood"),
        handbookSection(31, "31.3.1", "Meeting with Youth"),
      ],
    },
    {
      id: "bp-interviews",
      title: "Interviews and the common judge",
      minutes: 3,
      why: "The bishop is the common judge in the ward. Only the bishop meets with ward members about matters of worthiness, abuse, and approval to use fast-offering funds.",
      steps: [
        "Use the table in 31.2.2 to see which interviews are the bishop’s alone and which a counselor may conduct.",
        "Follow the guiding principles in 31.1.",
        "When meeting with a member of the opposite sex, a child, or a youth, ensure that a parent or another adult is present.",
        "Keep confidences, including after you are released.",
        "For serious sins, follow chapter 32. Confer with the stake president and obtain his approval before holding a membership council.",
      ],
      sources: [
        handbookSection(7, "7.1.3", "Common Judge"),
        handbookSection(31, "31.1", "Guiding Principles"),
        handbookSection(31, "31.2.2", "Types of Interviews"),
        handbookChapter(26),
        handbookChapter(32),
      ],
    },
    {
      id: "bp-callings",
      title: "Callings and releases",
      minutes: 3,
      why: "Callings to serve the Lord are sacred. Receiving a call should be a meaningful spiritual experience for a member. Callings are not extended in a casual manner.",
      steps: [
        "Check the Chart of Callings for who recommends, approves, sustains, and sets apart each calling.",
        "Some ward callings need approval from the stake presidency and high council. Examples are bishopric counselors, the ward clerk, and the ward executive secretary.",
        "Keep proposed callings and releases confidential until they are announced.",
        "Give all members opportunities to serve. Calling the same people repeatedly can overburden them and their families.",
      ],
      ourStake: [
        "Send names that need stake action with the calling submission form. No login is needed. The stake presidency sees each submission in their callings list.",
      ],
      sources: [
        handbookSection(30, "30.8", "Chart of Callings"),
        handbookSection(30, "30.2", "Extending a Calling"),
        handbookSection(30, "30.1.4", "Confidentiality"),
        handbookSection(4, "4.2.6", "Prepare Others to Be Leaders and Teachers"),
      ],
      appLink: { label: "Open the calling submission form", href: PUBLIC_RECOMMEND_PATH },
    },
    {
      id: "bp-care",
      title: "Ministering and caring for those in need",
      minutes: 3,
      why: "The bishop has a divine mandate to seek out and care for those with temporal needs. He delegates much of this work to the Relief Society and elders quorum presidencies. Certain duties are his alone.",
      steps: [
        "Guide the elders quorum and Relief Society presidencies as they lead ministering in the ward.",
        "Approve ministering companionships and assignments.",
        "Only the bishop decides the type, amount, and duration of temporal assistance and approves fast-offering assistance.",
        "Teach the law of the fast and encourage members to give a generous fast offering.",
      ],
      sources: [
        handbookSection(7, "7.1.4.1", "Leading Efforts to Care for Those with Temporal Needs"),
        handbookSection(21, "21.2.1", "Making Assignments"),
        handbookSection(22, "22.6.1", "Bishop and His Counselors"),
      ],
    },
    {
      id: "bp-finances",
      title: "Finances and records",
      minutes: 2,
      why: "The bishop ensures that ward funds are properly handled and accounted for. He may assign much of the work with records and finances to his counselors and clerks.",
      steps: [
        "Follow the companionship principle. Two persons are actively involved when recording and disbursing Church funds.",
        "Review the financial statement each month.",
        "Never share passwords to Church financial systems.",
        "Be available to answer questions during audits. Resolve any issues promptly.",
      ],
      sources: [
        handbookSection(34, "34.2.1", "Bishopric"),
        handbookSection(34, "34.5.1", "Companionship Principle"),
        handbookSection(7, "7.1.5", "Records, Finances, and the Meetinghouse"),
      ],
    },
    {
      id: "bp-abuse",
      title: "Abuse: prevent and respond",
      minutes: 3,
      why: "The Church’s position is that abuse cannot be tolerated in any form. The first and immediate responsibility of Church leaders is to help those who have been abused and to protect vulnerable persons from future abuse.",
      steps: [
        "Promptly call the abuse help line about every situation in which a person may have been abused or is at risk of being abused. United States and Canada: 1-801-240-1911. Other numbers are in 38.6.2.1.",
        "Notify the stake president.",
        "Complete children and youth protection training within one month of being sustained. Repeat it every three years. All who work with children and youth must complete it.",
        "At least two adults must be present at all Church activities attended by children and youth.",
        "In ward council, regularly review Church policies and guidelines on preventing and responding to abuse.",
      ],
      sources: [
        handbookSection(38, "38.6.2", "Abuse"),
        handbookSection(38, "38.6.2.1", "Abuse Help Line"),
        handbookSection(38, "38.6.2.6", "Stake and Ward Councils"),
        handbookSection(20, "20.7.1", "Adult Supervision"),
        PROTECTING_CHILDREN_TRAINING,
        LIFE_HELP_ABUSE,
      ],
    },
    {
      id: "bp-stake",
      title: "Working with the stake",
      minutes: 2,
      why: "The bishopric receives guidance from the stake presidency. The stake presidency assigns a high councilor to each ward. He supports the bishop. He does not preside over him.",
      steps: [
        "Counsel with the stake president early when you are unsure. Ask rather than guess at policy.",
        "Welcome your assigned high councilor. Tell him what the ward needs from the stake.",
        "Take part in stake bishops’ council. It is held at least quarterly and does not take the place of your regular interview with the stake president.",
      ],
      ourStake: [
        "Your high councilor sits with the bishopric on the stand and gives stake updates first on the ward council agenda.",
        "Bishopric ministering visits and bishops’ council are on the stake’s Thursday schedule.",
      ],
      sources: [
        handbookSection(6, "6.5.1", "Represent the Stake Presidency"),
        handbookSection(6, "6.2.1.2", "Bishoprics"),
        handbookSection(29, "29.3.10", "Stake Bishops’ Council Meeting"),
      ],
    },
  ],
}
