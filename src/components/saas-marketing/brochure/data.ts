// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

// Bilqalam (بالقلم) brochure copy — the school-facing name of Hogwarts. Same six-sheet shape as
// the databayt company profile (marketing src/components/marketing/profile/data.ts) so the sheets mirror its layouts one for one.
// Honest by design: only modules that are live and shown in real screens, no school names,
// no invented numbers. The price follows ../pricing/rates.ts.

export type IconName =
  | "admission"
  | "students"
  | "teachers"
  | "timetable"
  | "attendance"
  | "exams"
  | "grades"
  | "assignments"
  | "live"
  | "fees"
  | "reports"
  | "transport"
  | "library"
  | "events"
  | "classrooms"
  | "announcements"
  | "messages"
  | "parents"
  | "app"
  | "language"
  | "assistant"

export type Brochure = {
  footer: string
  page: string
  cover: {
    brand: string
    label: string
    tagline: string
    lead: string
    highlight: string
    url: string
  }
  about: {
    eyebrow: string
    title: string
    paragraphs: string[]
    rolesTitle: string
    roles: { title: string; body: string }[]
  }
  pillars: {
    eyebrow: string
    title: string
    intro: string
    items: { word: string; title: string; body: string }[]
  }
  screens: {
    eyebrow: string
    title: string
    intro: string
    /** shot: public/brochure/shots/<shot>-<lang>.jpg, real screens from the demo school. */
    items: { label: string; name: string; line: string; shot: string }[]
  }
  modules: {
    eyebrow: string
    title: string
    lede: string
    groups: {
      title: string
      items: { name: string; icon: IconName; blurb: string }[]
    }[]
  }
  price: {
    eyebrow: string
    title: string
    intro: string
    amount: string
    currency: string
    unit: string
    facts: { big: string; body: string }[]
    stepsTitle: string
    steps: { title: string; body: string }[]
    contact: string[]
  }
}

const CONTACT = {
  web: "balqalam.com",
  email: "hi@databayt.org",
  phone: "+250 780 984 777",
}

export const brochure: { en: Brochure; ar: Brochure } = {
  en: {
    footer: "Bilqalam · School management",
    page: "Page",
    cover: {
      brand: "Bilqalam",
      label: "School management system",
      tagline: "Your school,",
      lead: "in one",
      highlight: "place",
      url: CONTACT.web,
    },
    about: {
      eyebrow: "Why",
      title: "Less paperwork. More teaching.",
      paragraphs: [
        "Bilqalam brings the whole school into one system: admission, students, teachers, the timetable, attendance, exams, grades, fees and messages to parents. Arabic and English, from the first day.",
        "Every school gets its own address on the web (yourschool.balqalam.com), its own name and logo, and can have its own Android app for parents and staff.",
        "A built-in assistant answers questions about using the system at any hour, and our support team is one message away.",
        "The office gets its hours back, and teachers get back to teaching.",
      ],
      rolesTitle: "For everyone in the school",
      roles: [
        {
          title: "Leadership",
          body: "One dashboard for the whole school: enrolment, attendance, results and fees, with reports ready to print.",
        },
        {
          title: "Teachers",
          body: "Take attendance in seconds, enter grades once, see the week's timetable and teach live classes online.",
        },
        {
          title: "Parents",
          body: "Follow attendance, grades, fees and announcements from the phone, without a visit to the office.",
        },
        {
          title: "Students",
          body: "The timetable, assignments, exam results and live classes, all in one sign-in.",
        },
      ],
    },
    pillars: {
      eyebrow: "Platform",
      title: "Four pillars, one system",
      intro:
        "Everything a school runs on, connected, so a record entered once appears everywhere it is needed.",
      items: [
        {
          word: "Academics",
          title: "Timetable, attendance and grades",
          body: "Build the timetable, take attendance by class, run exams from a question bank and issue report cards.",
        },
        {
          word: "Finance",
          title: "Fees and payments",
          body: "Fee structures, instalments, scholarships and fines, with every payment recorded and every balance clear.",
        },
        {
          word: "Families",
          title: "Parents in the loop",
          body: "Announcements, messages and a parent portal that shows each child's day, grades and fees.",
        },
        {
          word: "Live",
          title: "Live classes",
          body: "Teach online from the timetable: students join from the browser or the app, and attendance is taken for you.",
        },
      ],
    },
    screens: {
      eyebrow: "Inside",
      title: "See it at work",
      intro: "Real screens from the system, taken in our demo school.",
      items: [
        {
          label: "Every morning",
          name: "Dashboard",
          line: "The school at a glance: today's events, open issues and every section one tap away.",
          shot: "dashboard",
        },
        {
          label: "Every class",
          name: "Attendance",
          line: "Mark the class present, absent or late in seconds; parents see it the same day.",
          shot: "attendance",
        },
        {
          label: "Every term",
          name: "Exams",
          line: "Schedule exams, build them from a question bank and publish the results.",
          shot: "exam",
        },
        {
          label: "Every payment",
          name: "Fees",
          line: "Collected, pending and overdue fees, scholarships and fines on one page.",
          shot: "payment",
        },
        {
          label: "Every week",
          name: "Timetable",
          line: "The week for every class and every teacher, with clashes caught before they happen.",
          shot: "timetable",
        },
      ],
    },
    modules: {
      eyebrow: "Modules",
      title: "Everything included",
      lede: "Every school gets every module. Nothing to unlock later and no add-ons to buy.",
      groups: [
        {
          title: "Students and staff",
          items: [
            {
              name: "Admission",
              icon: "admission",
              blurb: "Online applications, merit lists and enrolment",
            },
            {
              name: "Students",
              icon: "students",
              blurb: "Records, levels, guardians and documents",
            },
            {
              name: "Teachers",
              icon: "teachers",
              blurb: "Profiles, subjects, sign-ins and timetables",
            },
          ],
        },
        {
          title: "Teaching and learning",
          items: [
            {
              name: "Timetable",
              icon: "timetable",
              blurb: "The week for every class and teacher",
            },
            {
              name: "Attendance",
              icon: "attendance",
              blurb: "By class, with reports for each student",
            },
            {
              name: "Exams",
              icon: "exams",
              blurb: "Scheduling, question bank and results",
            },
            {
              name: "Gradebook",
              icon: "grades",
              blurb: "Grades entered once, report cards ready",
            },
            {
              name: "Assignments",
              icon: "assignments",
              blurb: "Set, submit and mark homework",
            },
            {
              name: "Live classes",
              icon: "live",
              blurb: "Online lessons from the timetable",
            },
          ],
        },
        {
          title: "Finance and operations",
          items: [
            {
              name: "Fees",
              icon: "fees",
              blurb: "Structures, instalments, scholarships, fines",
            },
            {
              name: "Reports",
              icon: "reports",
              blurb: "Attendance, results and finance, ready to print",
            },
            {
              name: "Transport",
              icon: "transport",
              blurb: "Routes, buses and the students on them",
            },
            {
              name: "Library",
              icon: "library",
              blurb: "The school's books and who borrowed them",
            },
            {
              name: "Classrooms",
              icon: "classrooms",
              blurb: "Rooms, sections and who sits where",
            },
            {
              name: "Events",
              icon: "events",
              blurb: "The school calendar, trips and meetings",
            },
          ],
        },
        {
          title: "Communication",
          items: [
            {
              name: "Announcements",
              icon: "announcements",
              blurb: "To the school, a class or one family",
            },
            {
              name: "Messages",
              icon: "messages",
              blurb: "Direct messages between staff and parents",
            },
            {
              name: "Parent portal",
              icon: "parents",
              blurb: "Each child's day, grades and fees",
            },
            {
              name: "Android app",
              icon: "app",
              blurb: "The school's own app for phones",
            },
            {
              name: "Arabic and English",
              icon: "language",
              blurb: "Switch language with one tap",
            },
            {
              name: "Assistant",
              icon: "assistant",
              blurb: "Answers questions about the system",
            },
          ],
        },
      ],
    },
    price: {
      eyebrow: "Price",
      title: "One price for every student",
      intro:
        "No tiers and no hidden extras: every module is included for every school.",
      amount: "24",
      currency: "SAR",
      unit: "per student, per year",
      facts: [
        {
          big: "1 month",
          body: "free for every new school, before the first payment",
        },
        {
          big: "No minimum",
          body: "you pay for the students you have, from the first one",
        },
        {
          big: "4 × 25%",
          body: "instalments, due at the end of four consecutive months",
        },
      ],
      stepsTitle: "Getting started",
      steps: [
        {
          title: "Talk to us",
          body: "We open your school at its own address, with your name and logo.",
        },
        {
          title: "Bring your lists",
          body: "Students and teachers come in from a spreadsheet, not typed one by one.",
        },
        {
          title: "Go live",
          body: "Staff and parents sign in with their own accounts, and the free month begins.",
        },
      ],
      contact: [
        "A Databayt product",
        CONTACT.web,
        CONTACT.email,
        CONTACT.phone,
      ],
    },
  },

  ar: {
    footer: "بالقلم · إدارة المدارس",
    page: "صفحة",
    cover: {
      brand: "بالقلم",
      label: "نظام إدارة المدارس",
      tagline: "مدرستك",
      lead: "في",
      highlight: "مكان واحد",
      url: CONTACT.web,
    },
    about: {
      eyebrow: "لماذا",
      title: "أوراق أقل، وتعليم أكثر.",
      paragraphs: [
        "يجمع «بالقلم» المدرسة كلها في نظام واحد: القبول والطلاب والمعلمين والجدول والحضور والامتحانات والدرجات والرسوم والتواصل مع أولياء الأمور، بالعربية والإنجليزية من اليوم الأول.",
        "لكل مدرسة عنوانها الخاص على الإنترنت (اسم-مدرستك.balqalam.com) باسمها وشعارها، ويمكن أن يكون لها تطبيقها الخاص على أندرويد لأولياء الأمور والموظفين.",
        "مساعد ذكي داخل النظام يجيب عن أسئلة الاستخدام في أي ساعة، وفريق الدعم على بُعد رسالة واحدة.",
        "يستعيد المكتب ساعاته، ويعود المعلمون إلى التعليم.",
      ],
      rolesTitle: "لكل من في المدرسة",
      roles: [
        {
          title: "الإدارة",
          body: "لوحة واحدة للمدرسة كلها: القبول والحضور والنتائج والرسوم، مع تقارير جاهزة للطباعة.",
        },
        {
          title: "المعلمون",
          body: "تسجيل الحضور في ثوانٍ، وإدخال الدرجات مرة واحدة، وجدول الأسبوع، والحصص المباشرة عبر الإنترنت.",
        },
        {
          title: "أولياء الأمور",
          body: "متابعة الحضور والدرجات والرسوم والإعلانات من الجوال، دون زيارة المكتب.",
        },
        {
          title: "الطلاب",
          body: "الجدول والواجبات ونتائج الامتحانات والحصص المباشرة، بدخول واحد.",
        },
      ],
    },
    pillars: {
      eyebrow: "المنصة",
      title: "أربع ركائز في نظام واحد",
      intro:
        "كل ما تقوم عليه المدرسة، مترابطًا، فالسجل الذي يُدخل مرة يظهر في كل مكان يُحتاج إليه.",
      items: [
        {
          word: "الأكاديمي",
          title: "الجدول والحضور والدرجات",
          body: "بناء الجدول، وتسجيل الحضور لكل فصل، وامتحانات من بنك الأسئلة، وشهادات جاهزة.",
        },
        {
          word: "المالية",
          title: "الرسوم والمدفوعات",
          body: "هياكل الرسوم والأقساط والمنح والغرامات، وكل دفعة مسجّلة وكل رصيد واضح.",
        },
        {
          word: "الأسرة",
          title: "أولياء الأمور في الصورة",
          body: "إعلانات ورسائل وبوابة لولي الأمر تعرض يوم كل طالب ودرجاته ورسومه.",
        },
        {
          word: "مباشر",
          title: "الحصص المباشرة",
          body: "التدريس عبر الإنترنت من الجدول نفسه: يدخل الطلاب من المتصفح أو التطبيق، ويُسجَّل الحضور تلقائيًا.",
        },
      ],
    },
    screens: {
      eyebrow: "من الداخل",
      title: "شاهده يعمل",
      intro: "شاشات حقيقية من النظام، من مدرستنا التجريبية.",
      items: [
        {
          label: "كل صباح",
          name: "لوحة التحكم",
          line: "المدرسة في لمحة: فعاليات اليوم والمسائل المفتوحة وكل قسم على بُعد لمسة.",
          shot: "dashboard",
        },
        {
          label: "كل حصة",
          name: "الحضور",
          line: "تسجيل الحضور والغياب والتأخير في ثوانٍ، ويراه ولي الأمر في اليوم نفسه.",
          shot: "attendance",
        },
        {
          label: "كل فصل دراسي",
          name: "الامتحانات",
          line: "جدولة الامتحانات وبناؤها من بنك الأسئلة ونشر النتائج.",
          shot: "exam",
        },
        {
          label: "كل دفعة",
          name: "الرسوم",
          line: "المحصّل والمعلّق والمتأخر والمنح والغرامات في صفحة واحدة.",
          shot: "payment",
        },
        {
          label: "كل أسبوع",
          name: "الجدول",
          line: "أسبوع كل فصل وكل معلم، مع كشف التعارض قبل وقوعه.",
          shot: "timetable",
        },
      ],
    },
    modules: {
      eyebrow: "الوحدات",
      title: "كل شيء مشمول",
      lede: "كل مدرسة تحصل على كل الوحدات. لا شيء يُفتح لاحقًا ولا إضافات تُشترى.",
      groups: [
        {
          title: "الطلاب والموظفون",
          items: [
            {
              name: "القبول",
              icon: "admission",
              blurb: "طلبات إلكترونية وقوائم مفاضلة وتسجيل",
            },
            {
              name: "الطلاب",
              icon: "students",
              blurb: "السجلات والمراحل وأولياء الأمور والمستندات",
            },
            {
              name: "المعلمون",
              icon: "teachers",
              blurb: "الملفات والمواد وبيانات الدخول والجداول",
            },
          ],
        },
        {
          title: "التعليم والتعلم",
          items: [
            {
              name: "الجدول",
              icon: "timetable",
              blurb: "أسبوع كل فصل وكل معلم",
            },
            {
              name: "الحضور",
              icon: "attendance",
              blurb: "لكل فصل، مع تقارير لكل طالب",
            },
            {
              name: "الامتحانات",
              icon: "exams",
              blurb: "الجدولة وبنك الأسئلة والنتائج",
            },
            {
              name: "الدرجات",
              icon: "grades",
              blurb: "تُدخل مرة، والشهادات جاهزة",
            },
            {
              name: "الواجبات",
              icon: "assignments",
              blurb: "إرسال الواجبات وتسليمها وتصحيحها",
            },
            {
              name: "الحصص المباشرة",
              icon: "live",
              blurb: "دروس عبر الإنترنت من الجدول",
            },
          ],
        },
        {
          title: "المالية والتشغيل",
          items: [
            {
              name: "الرسوم",
              icon: "fees",
              blurb: "الهياكل والأقساط والمنح والغرامات",
            },
            {
              name: "التقارير",
              icon: "reports",
              blurb: "الحضور والنتائج والمالية، جاهزة للطباعة",
            },
            {
              name: "النقل",
              icon: "transport",
              blurb: "المسارات والحافلات وطلابها",
            },
            {
              name: "المكتبة",
              icon: "library",
              blurb: "كتب المدرسة ومن استعارها",
            },
            {
              name: "الفصول",
              icon: "classrooms",
              blurb: "القاعات والشُّعب وتوزيع الطلاب",
            },
            {
              name: "الفعاليات",
              icon: "events",
              blurb: "تقويم المدرسة والرحلات والاجتماعات",
            },
          ],
        },
        {
          title: "التواصل",
          items: [
            {
              name: "الإعلانات",
              icon: "announcements",
              blurb: "للمدرسة أو لفصل أو لأسرة واحدة",
            },
            {
              name: "الرسائل",
              icon: "messages",
              blurb: "رسائل مباشرة بين الموظفين وأولياء الأمور",
            },
            {
              name: "بوابة ولي الأمر",
              icon: "parents",
              blurb: "يوم كل طالب ودرجاته ورسومه",
            },
            {
              name: "تطبيق أندرويد",
              icon: "app",
              blurb: "تطبيق المدرسة الخاص على الجوال",
            },
            {
              name: "عربي وإنجليزي",
              icon: "language",
              blurb: "تبديل اللغة بلمسة واحدة",
            },
            {
              name: "المساعد الذكي",
              icon: "assistant",
              blurb: "يجيب عن أسئلة استخدام النظام",
            },
          ],
        },
      ],
    },
    price: {
      eyebrow: "السعر",
      title: "سعر واحد لكل طالب",
      intro: "لا باقات ولا تكاليف خفية: كل الوحدات مشمولة لكل مدرسة.",
      amount: "24",
      currency: "ريال",
      unit: "لكل طالب في السنة",
      facts: [
        { big: "شهر مجاني", body: "لكل مدرسة جديدة، قبل الدفعة الأولى" },
        { big: "بلا حد أدنى", body: "تدفع عن عدد طلابك فقط، من الطالب الأول" },
        { big: "4 أقساط", body: "كل قسط 25%، في نهاية أربعة أشهر متتالية" },
      ],
      stepsTitle: "كيف نبدأ",
      steps: [
        {
          title: "تواصل معنا",
          body: "نفتح مدرستك على عنوانها الخاص، باسمها وشعارها.",
        },
        {
          title: "أحضر قوائمك",
          body: "يدخل الطلاب والمعلمون من جدول بيانات، لا واحدًا واحدًا.",
        },
        {
          title: "انطلق",
          body: "يدخل الموظفون وأولياء الأمور بحساباتهم الخاصة، ويبدأ الشهر المجاني.",
        },
      ],
      contact: ["من منتجات داتابيت", CONTACT.web, CONTACT.email, CONTACT.phone],
    },
  },
}
