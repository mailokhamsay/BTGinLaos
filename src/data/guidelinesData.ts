export interface GuidelineItem {
  id: string;
  en: string;
  lo: string;
}

export interface GuidelineSection {
  id: string;
  titleEn: string;
  titleLo: string;
  subtitleEn: string;
  subtitleLo: string;
  items: GuidelineItem[];
}

export const GUIDELINE_SECTIONS: GuidelineSection[] = [
  {
    id: 'arrival',
    titleEn: '01. Arrival & Registration',
    titleLo: '01. ການມາຮອດ ແລະ ລົງທະບຽນ',
    subtitleEn: 'Mahosot Hospital New Building, 4th Floor, Zone A — Department of Surgery',
    subtitleLo: 'ໂຮງໝໍມະໂຫສົດ ຕຶກໃໝ່, ຊັ້ນ 4, ໂຊນ A — ພະແນກສັນຍະກຳ',
    items: [
      {
        id: 'arr-1',
        en: 'Arrive 15 minutes before your shift starts to prepare supplies and brief with your shift lead.',
        lo: 'ກະລຸນາມາກ່ອນໂມງເລີ່ມ 15 ນາທີ ເພື່ອກະກຽມອຸປະກອນ ແລະ ປະສານງານກັບຜູ້ນຳຮອບອາສາ.',
      },
      {
        id: 'arr-2',
        en: 'Pick up the Room 10 storage key at the nurse station near reception.',
        lo: 'ຂໍກະແຈຫ້ອງເກັບເຄື່ອງ (ຫ້ອງ 10) ຢູ່ໂຕະພະຍາບານໃກ້ຈຸດຕ້ອນຮັບ.',
      },
      {
        id: 'arr-3',
        en: 'Sign the daily volunteer registration sheet at the ward desk.',
        lo: 'ເຊັນຊື່ໃນໃບລົງທະບຽນອາສາສະໝັກປະຈຳວັນຢູ່ໂຕະພະຍາບານ.',
      },
      {
        id: 'arr-4',
        en: 'Take a Volunteer Badge and wear it visibly during your shift (remember to return it before leaving).',
        lo: 'ໃສ່ບັດອາສາສະໝັກໃຫ້ເຫັນຊັດເຈນຕະຫຼອດເວລາປະຕິບັດໜ້າທີ່ (ສົ່ງຄືນກ່ອນກັບບ້ານ).',
      },
    ],
  },
  {
    id: 'setup',
    titleEn: '02. Activity Setup',
    titleLo: '02. ການຈັດກຽມພື້ນທີ່ກິດຈະກຳ',
    subtitleEn: 'Setting up the pediatric play space safely and respectfully',
    subtitleLo: 'ການຈັດກຽມພື້ນທີ່ຫຼິ້ນສຳລັບເດັກນ້ອຍໃຫ້ປອດໄພ ແລະ ເປັນລະບຽບ',
    items: [
      {
        id: 'set-1',
        en: 'Bring out the black toy box and clean volunteer floor mats from Room 9 / Room 10.',
        lo: 'ນຳກ່ອງເຄື່ອງຫຼິ້ນສີດຳ ແລະ ສາດປູພື້ນຂອງອາສາອອກມາຈາກຫ້ອງ 9 / ຫ້ອງ 10.',
      },
      {
        id: 'set-2',
        en: 'Do NOT use patient bed mats or ward medical blankets for floor play.',
        lo: 'ຫ້າມນຳໃຊ້ສາດ ຫຼື ຜ້າປູຕຽງຂອງຄົນເຈັບມາປູຫຼິ້ນກິດຈະກຳເດັດຂາດ.',
      },
      {
        id: 'set-3',
        en: 'Coordinate gently with ward nurses before inviting children and parents to join.',
        lo: 'ປະສານງານກັບພະຍາບານປະຈຳຕຶກກ່ອນເຊີນເດັກນ້ອຍ ແລະ ຜູ້ປົກຄອງເຂົ້າຮ່ວມ.',
      },
    ],
  },
  {
    id: 'ideas',
    titleEn: '03. Activity Ideas',
    titleLo: '03. ແນວຄວາມຄິດກິດຈະກຳສຳລັບເດັກ',
    subtitleEn: 'Adapt energy levels to post-surgery comfort and age groups',
    subtitleLo: 'ປັບກິດຈະກຳໃຫ້ເໝາະສົມກັບອາຍຸ ແລະ ສະພາບຮ່າງກາຍຂອງເດັກຫຼັງຜ່າຕັດ',
    items: [
      {
        id: 'idea-1',
        en: 'Toys & Games: Wooden puzzles, building blocks, matching cards, and soft plush toys.',
        lo: 'ເຄື່ອງຫຼິ້ນ ແລະ ເກມ: ຈິກຊໍໄມ້, ຕົວຕໍ່, ບັດຈັບຄູ່ ແລະ ຕຸກກະຕານຸ່ມ.',
      },
      {
        id: 'idea-2',
        en: 'Individual or small-group play for children who feel shy or tire easily.',
        lo: 'ຫຼິ້ນເປັນກຸ່ມນ້ອຍ ຫຼື ລາຍບຸກຄົນ ສຳລັບເດັກທີ່ອາຍ ຫຼື ຍັງອ່ອນເພຍ.',
      },
      {
        id: 'idea-3',
        en: 'Bedside storytelling for patients who cannot leave their beds.',
        lo: 'ເລົ່ານິທານຂ້າງຕຽງ ສຳລັບເດັກທີ່ບໍ່ສາມາດລຸກອອກຈາກຕຽງໄດ້.',
      },
      {
        id: 'idea-4',
        en: 'Drawing, coloring sheets, and origami folding at low tables.',
        lo: 'ແຕ້ມຮູບ, ລະບາຍສີ ແລະ ພັບເຈ້ຍຢູ່ໂຕະນ້ອຍ.',
      },
      {
        id: 'idea-5',
        en: 'Music & gentle dance sessions (borrow the portable speaker/mic from the nurse desk).',
        lo: 'ຮ້ອງເພງ ແລະ ເຕັ້ນເບົາໆ (ສາມາດຢືມລຳໂພງ/ໄມຈາກໂຕະພະຍາບານໄດ້).',
      },
    ],
  },
  {
    id: 'safety',
    titleEn: '04. Safety & Wrap-Up Rules',
    titleLo: '04. ກົດຄວາມປອດໄພ ແລະ ການເກັບມ້ຽນ',
    subtitleEn: 'Protect young patients and leave the ward spotless',
    subtitleLo: 'ປົກປ້ອງຄວາມປອດໄພຂອງເດັກ ແລະ ເກັບມ້ຽນສະຖານທີ່ໃຫ້ສະອາດ',
    items: [
      {
        id: 'saf-1',
        en: 'Watch small jigsaw pieces closely around toddlers to prevent choking hazards.',
        lo: 'ເຝົ້າລະວັງຊິ້ນສ່ວນຈິກຊໍນ້ອຍໆຢ່າງໃກ້ຊິດ ເພື່ອປ້ອງກັນເດັກນ້ອຍເອົາເຂົ້າປາກ.',
      },
      {
        id: 'saf-2',
        en: 'No hard, sharp, or throwing objects inside the ward play area.',
        lo: 'ຫ້າມນຳໃຊ້ວັດຖຸແຂງ, ແຫຼມຄົມ ຫຼື ການໂຍນເຄື່ອງຫຼິ້ນພາຍໃນຫໍຄົນເຈັບ.',
      },
      {
        id: 'saf-3',
        en: 'Keep all toys inside the designated Zone A activity mat zone (wipe down shared toys after play).',
        lo: 'ເກັບເຄື່ອງຫຼິ້ນໃຫ້ຢູ່ພາຍໃນໂຊນກິດຈະກຳ A ເທົ່ານັ້ນ (ເຊັດທຳຄວາມສະອາດຫຼັງຫຼິ້ນແລ້ວ).',
      },
      {
        id: 'saf-4',
        en: 'Return all boxes, mats, badges, and supplies to Room 9 / Room 10 and hand the key back to the reception nurse.',
        lo: 'ເກັບກ່ອງເຄື່ອງຫຼິ້ນ, ສາດ, ບັດອາສາຄືນຫ້ອງ 9/10 ແລະ ສົ່ງກະແຈຄືນພະຍາບານຕ້ອນຮັບ.',
      },
    ],
  },
];

export interface TaskBrief {
  id: string;
  roleEn: string;
  roleLo: string;
  summaryEn: string;
  summaryLo: string;
  responsibilitiesEn: string[];
  responsibilitiesLo: string[];
  languageNeed: string;
}

export const REGISTRATION_TASK_BRIEFS: TaskBrief[] = [
  {
    id: 'reg-desk',
    roleEn: 'Registration Desk',
    roleLo: 'ໂຕະລົງທະບຽນ',
    summaryEn: 'First warm welcome for arriving surgical families, verifying patient names and intake forms.',
    summaryLo: 'ຕ້ອນຮັບຄອບຄົວຄົນເຈັບຢ່າງອົບອຸ່ນ, ກວດສອບລາຍຊື່ ແລະ ແບບຟອມລົງທະບຽນ.',
    responsibilitiesEn: [
      'Greet families and help them check in smoothly at the Zone A table.',
      'Confirm patient name, age, province, and guardian phone contact.',
      'Guide families to the waiting area or Computer Desk.',
    ],
    responsibilitiesLo: [
      'ຕ້ອນຮັບຄອບຄົວຄົນເຈັບ ແລະ ຊ່ວຍເຫຼືອໃນການລົງທະບຽນຢູ່ໂຕະໂຊນ A.',
      'ກວດສອບຊື່, ອາຍຸ, ແຂວງ ແລະ ເບີໂທຜູ້ປົກຄອງ.',
      'ນຳທາງຄອບຄົວໄປບ່ອນນັ່ງລໍຖ້າ ຫຼື ໂຕະຄອມພິວເຕີ.',
    ],
    languageNeed: 'LA / LA+EN',
  },
  {
    id: 'comp-desk',
    roleEn: 'Computer Desk',
    roleLo: 'ໂຕະຄອມພິວເຕີ',
    summaryEn: 'Digital intake data entry and photo/chart matching for surgical screening records.',
    summaryLo: 'ບັນທຶກຂໍ້ມູນຄົນເຈັບເຂົ້າລະບົບຄອມພິວເຕີ ແລະ ຈັດລະບຽບເອກະສານກວດ.',
    responsibilitiesEn: [
      'Enter paper intake records accurately into the surgical mission database.',
      'Coordinate patient ID numbers with the Registration Desk and medical team.',
      'Double-check spelling of patient names and phone contacts.',
    ],
    responsibilitiesLo: [
      'ປ້ອນຂໍ້ມູນຈາກໃບລົງທະບຽນເຂົ້າລະບົບຖານຂໍ້ມູນໃຫ້ຖືກຕ້ອງ.',
      'ປະສານເລກລະຫັດຄົນເຈັບກັບໂຕະລົງທະບຽນ ແລະ ທີມແພດ.',
      'ກວດຄືນຄວາມຖືກຕ້ອງຂອງຊື່ ແລະ ເບີໂທຕິດຕໍ່.',
    ],
    languageNeed: 'LA+EN preferred',
  },
  {
    id: 'discharge-desk',
    roleEn: 'Discharge Desk',
    roleLo: 'ໂຕະຈຳໜ່າຍ',
    summaryEn: 'Supports families leaving the hospital with clear post-operative care and follow-up instructions.',
    summaryLo: 'ຊ່ວຍເຫຼືອຄອບຄົວຕອນກັບບ້ານ ພ້ອມແນະນຳການດູແລແຜ ແລະ ການນັດກວດຄືນ.',
    responsibilitiesEn: [
      'Review take-home hygiene, wound care, and medication schedules with parents.',
      'Confirm follow-up appointment dates and emergency contact numbers.',
      'Ensure families receive any discharge kit or nutrition package.',
    ],
    responsibilitiesLo: [
      'ທົບທວນວິທີຮັກສາຄວາມສະອາດ, ເບິ່ງແຍງບາດແຜ ແລະ ການກິນຢາໃຫ້ຜູ້ປົກຄອງ.',
      'ຢືນຢັນວັນນັດໝາຍກວດຄືນ ແລະ ເບີໂທຕິດຕໍ່ສຸກເສີນ.',
      'ມອບຊຸດອຸປະກອນດູແລຫຼັງອອກໂຮງໝໍໃຫ້ຄົບຖ້ວນ.',
    ],
    languageNeed: 'LA / LA+EN',
  },
  {
    id: 'nurses-support',
    roleEn: 'Nurses Desk Support',
    roleLo: 'ຊ່ວຍໂຕະພະຍາບານ',
    summaryEn: 'Assists ward nurses with queue flow, vitals organization, and patient room wayfinding.',
    summaryLo: 'ຊ່ວຍວຽກພະຍາບານໃນການຈັດຄິວ, ກະກຽມເອກະສານ ແລະ ນຳພາຄົນເຈັບເຂົ້າຫ້ອງກວດ.',
    responsibilitiesEn: [
      'Help call next patients gently and escort families to exam rooms.',
      'Keep registration trays, clipboards, and pens stocked at the nurse desk.',
      'Bridge communication between families and nursing staff.',
    ],
    responsibilitiesLo: [
      'ຊ່ວຍເອີ້ນຊື່ຄົນເຈັບ ແລະ ພາຄອບຄົວໄປຫ້ອງກວດ.',
      'ຈັດກຽມເອກະສານ, ກະດານຮອງຂຽນ ແລະ ບິກຢູ່ໂຕະພະຍາບານ.',
      'ຊ່ວຍປະສານສື່ສານລະຫວ່າງຄອບຄົວຄົນເຈັບ ແລະ ພະຍາບານ.',
    ],
    languageNeed: 'LA',
  },
  {
    id: 'exam-translation',
    roleEn: 'Exam Room Translation',
    roleLo: 'ແປພາສາຫ້ອງກວດ',
    summaryEn: 'Provides accurate, compassionate Lao–English medical interpretation between doctors and families.',
    summaryLo: 'ແປພາສາລາວ–ອັງກິດຢ່າງຖືກຕ້ອງ ແລະ ອົບອຸ່ນ ລະຫວ່າງທ່ານໝໍ ແລະ ຄອບຄົວຄົນເຈັບ.',
    responsibilitiesEn: [
      'Interpret clinical questions, surgical consent details, and family history accurately.',
      'Maintain strict patient confidentiality and calm, reassuring tone.',
      'Ask doctors to clarify medical terms whenever needed.',
    ],
    responsibilitiesLo: [
      'ແປຄຳຖາມທາງການແພດ, ລາຍລະອຽດການຜ່າຕັດ ແລະ ປະຫວັດຄົນເຈັບໃຫ້ຊັດເຈນ.',
      'ຮັກສາຄວາມລັບຂອງຄົນເຈັບ ແລະ ໃຊ້ນ້ຳສຽງທີ່ອົບອຸ່ນໃຫ້ກຳລັງໃຈ.',
      'ຖາມຢືນຢັນກັບທ່ານໝໍທັນທີຫາກມີຄຳສັບສະເພາະທາງການແພດ.',
    ],
    languageNeed: 'LA+EN required',
  },
];
