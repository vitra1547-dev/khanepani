import type { Ward } from '../types/water';
import { DEFAULT_TESTING_EMAILS_STRING } from '../utils/gmailMime';

export interface BulkConsumerInput {
  consumerCode: string;
  name: string;
  phone: string;
  ward: Ward;
  address: string;
  meterNumber: string;
  initialReading: number;
  email?: string;
}

/**
 * Verified 100-household consumer registry extracted from the uploaded PDF
 * (/assets/aistudio/Untitled_document_8e91a2d9.pdf, SK-0001 to SK-0100).
 * Real consumers (`isSeed: false`) with initial previous meter reading (`अघिल्लो युनिट`).
 */
const BASE_SK_PDF_CONSUMERS: readonly BulkConsumerInput[] = [
  { consumerCode: 'SK-0001', name: 'राम बहादुर थापा', phone: '9842100000', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2001', initialReading: 121 },
  { consumerCode: 'SK-0002', name: 'सीता देवी अधिकारी', phone: '9842119437', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2002', initialReading: 225 },
  { consumerCode: 'SK-0003', name: 'हरि प्रसाद भट्टराई', phone: '9842138874', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2003', initialReading: 330 },
  { consumerCode: 'SK-0004', name: 'गंगा माया गुरुङ', phone: '9842158311', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2004', initialReading: 434 },
  { consumerCode: 'SK-0005', name: 'श्याम सुन्दर राई', phone: '9842177748', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2005', initialReading: 528 },
  { consumerCode: 'SK-0006', name: 'गीता कुमारी पौडेल', phone: '9842197185', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2006', initialReading: 650 },
  { consumerCode: 'SK-0007', name: 'कृष्ण प्रसाद दाहाल', phone: '9842216622', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2007', initialReading: 800 },
  { consumerCode: 'SK-0008', name: 'लक्ष्मी माया लिम्बू', phone: '9842236059', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2008', initialReading: 633 },
  { consumerCode: 'SK-0009', name: 'भीम बहादुर कार्की', phone: '9842255496', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2009', initialReading: 742 },
  { consumerCode: 'SK-0010', name: 'सरिता कुमारी घिमिरे', phone: '9842274933', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2010', initialReading: 847 },
  { consumerCode: 'SK-0011', name: 'डिल्ली राम कोइराला', phone: '9842294370', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2011', initialReading: 938 },
  { consumerCode: 'SK-0012', name: 'पवित्रा देवी सुवेदी', phone: '9842313807', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2012', initialReading: 192 },

  { consumerCode: 'SK-0013', name: 'मोहन कुमार तामाङ', phone: '9842333244', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2013', initialReading: 307 },
  { consumerCode: 'SK-0014', name: 'राधा कुमारी भण्डारी', phone: '9842352681', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2014', initialReading: 402 },
  { consumerCode: 'SK-0015', name: 'टेक बहादुर मगर', phone: '9842372118', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2015', initialReading: 296 },
  { consumerCode: 'SK-0016', name: 'सुनिता देवी खड्का', phone: '9842391555', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2016', initialReading: 401 },
  { consumerCode: 'SK-0017', name: 'दिपक प्रसाद निरौला', phone: '9842410992', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2017', initialReading: 500 },
  { consumerCode: 'SK-0018', name: 'अञ्जना कुमारी रिमाल', phone: '9842430429', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2018', initialReading: 594 },
  { consumerCode: 'SK-0019', name: 'नरेश कुमार शाह', phone: '9842449866', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2019', initialReading: 701 },
  { consumerCode: 'SK-0020', name: 'कविता देवी रेग्मी', phone: '9842469303', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2020', initialReading: 812 },
  { consumerCode: 'SK-0021', name: 'गोपाल प्रसाद नेपाल', phone: '9842488740', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2021', initialReading: 906 },
  { consumerCode: 'SK-0022', name: 'निर्मला कुमारी ओली', phone: '9842508177', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2022', initialReading: 801 },
  { consumerCode: 'SK-0023', name: 'प्रमोद कुमार झा', phone: '9842527614', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2023', initialReading: 920 },
  { consumerCode: 'SK-0024', name: 'रेणुका देवी विष्ट', phone: '9842547051', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2024', initialReading: 174 },
  { consumerCode: 'SK-0025', name: 'कमल बहादुर श्रेष्ठ', phone: '9842566488', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2025', initialReading: 254 },

  { consumerCode: 'SK-0026', name: 'दुर्गा देवी बस्नेत', phone: '9842585925', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2026', initialReading: 356 },
  { consumerCode: 'SK-0027', name: 'योगेन्द्र प्रसाद ढकाल', phone: '9842605362', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2027', initialReading: 458 },
  { consumerCode: 'SK-0028', name: 'शान्ता माया तामाङ', phone: '9842624799', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2028', initialReading: 560 },
  { consumerCode: 'SK-0029', name: 'उमेश कुमार चौधरी', phone: '9842644236', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2029', initialReading: 459 },
  { consumerCode: 'SK-0030', name: 'मीना कुमारी राउत', phone: '9842663673', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2030', initialReading: 561 },
  { consumerCode: 'SK-0031', name: 'नवराज प्रसाद चापागाईं', phone: '9842683110', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2031', initialReading: 663 },
  { consumerCode: 'SK-0032', name: 'बबिता देवी काफ्ले', phone: '9842702547', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2032', initialReading: 765 },
  { consumerCode: 'SK-0033', name: 'दिनेश बहादुर थापामगर', phone: '9842721984', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2033', initialReading: 867 },
  { consumerCode: 'SK-0034', name: 'मञ्जु कुमारी बराल', phone: '9842741421', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2034', initialReading: 118 },
  { consumerCode: 'SK-0035', name: 'सन्तोष प्रसाद पोखरेल', phone: '9842760858', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2035', initialReading: 220 },
  { consumerCode: 'SK-0036', name: 'चन्दा देवी सापकोटा', phone: '9842780295', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2036', initialReading: 120 },
  { consumerCode: 'SK-0037', name: 'राजेन्द्र कुमार राजवंशी', phone: '9842799732', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2037', initialReading: 221 },
  { consumerCode: 'SK-0038', name: 'कमला माया शेर्पा', phone: '9842819169', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2038', initialReading: 323 },

  { consumerCode: 'SK-0039', name: 'तुलसी राम खरेल', phone: '9842838606', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2039', initialReading: 525 },
  { consumerCode: 'SK-0040', name: 'भावना कुमारी सिग्देल', phone: '9842858043', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2040', initialReading: 527 },
  { consumerCode: 'SK-0041', name: 'हर्क बहादुर लिम्बू', phone: '9842877480', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2041', initialReading: 629 },
  { consumerCode: 'SK-0042', name: 'सावित्री देवी पराजुली', phone: '9842896917', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2042', initialReading: 731 },
  { consumerCode: 'SK-0043', name: 'विष्णु प्रसाद लम्साल', phone: '9842916354', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2043', initialReading: 635 },
  { consumerCode: 'SK-0044', name: 'अम्बिका कुमारी ढुङ्गेल', phone: '9842935791', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2044', initialReading: 732 },
  { consumerCode: 'SK-0045', name: 'खड्ग बहादुर राना', phone: '9842955228', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2045', initialReading: 834 },
  { consumerCode: 'SK-0046', name: 'यशोदा देवी गौली', phone: '9842974665', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2046', initialReading: 936 },
  { consumerCode: 'SK-0047', name: 'तिलक प्रसाद आचार्य', phone: '9842994102', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2047', initialReading: 200 },
  { consumerCode: 'SK-0048', name: 'माया देवी खतिवडा', phone: '9842113540', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2048', initialReading: 289 },
  { consumerCode: 'SK-0049', name: 'शेर बहादुर बुढाथोकी', phone: '9842132977', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2049', initialReading: 391 },
  { consumerCode: 'SK-0050', name: 'पुष्पा कुमारी बञ्जारा', phone: '9842152414', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2050', initialReading: 290 },
  { consumerCode: 'SK-0051', name: 'सूर्य बहादुर भुजेल', phone: '9842171851', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2051', initialReading: 392 },

  { consumerCode: 'SK-0052', name: 'इन्द्रा देवी गौतम', phone: '9842191288', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2052', initialReading: 494 },
  { consumerCode: 'SK-0053', name: 'नारायण प्रसाद तिमिल्सिना', phone: '9842210725', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2053', initialReading: 596 },
  { consumerCode: 'SK-0054', name: 'शोभा कुमारी न्यौपाने', phone: '9842230162', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2054', initialReading: 698 },
  { consumerCode: 'SK-0055', name: 'जित बहादुर लामा', phone: '9842249599', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2055', initialReading: 820 },
  { consumerCode: 'SK-0056', name: 'धन माया राई', phone: '9842269036', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2056', initialReading: 902 },
  { consumerCode: 'SK-0057', name: 'महेश कुमार यादव', phone: '9842288473', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2057', initialReading: 801 },
  { consumerCode: 'SK-0058', name: 'सरस्वती देवी ढकाल', phone: '9842307910', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2058', initialReading: 903 },
  { consumerCode: 'SK-0059', name: 'रमेश प्रसाद प्रसाईं', phone: '9842327347', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2059', initialReading: 154 },
  { consumerCode: 'SK-0060', name: 'कल्पना कुमारी सिटौला', phone: '9842346784', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2060', initialReading: 256 },
  { consumerCode: 'SK-0061', name: 'बद्री प्रसाद उप्रेती', phone: '9842366221', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2061', initialReading: 358 },
  { consumerCode: 'SK-0062', name: 'चम्पा माया गुरुङ', phone: '9842385658', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2062', initialReading: 460 },
  { consumerCode: 'SK-0063', name: 'सुरेश कुमार मण्डल', phone: '9842405095', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2063', initialReading: 562 },
  { consumerCode: 'SK-0064', name: 'उषा देवी महर्जन', phone: '9842424532', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2064', initialReading: 461 },

  { consumerCode: 'SK-0065', name: 'भेषराज प्रसाद बास्तोला', phone: '9842443969', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2065', initialReading: 563 },
  { consumerCode: 'SK-0066', name: 'तारा देवी फुयाल', phone: '9842463406', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2066', initialReading: 665 },
  { consumerCode: 'SK-0067', name: 'गजेन्द्र बहादुर क्षेत्री', phone: '9842482843', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2067', initialReading: 767 },
  { consumerCode: 'SK-0068', name: 'रमा कुमारी पाण्डे', phone: '9842502280', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2068', initialReading: 869 },
  { consumerCode: 'SK-0069', name: 'धन बहादुर दर्जी', phone: '9842521717', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2069', initialReading: 120 },
  { consumerCode: 'SK-0070', name: 'ललिता देवी दुलाल', phone: '9842541154', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2070', initialReading: 222 },
  { consumerCode: 'SK-0071', name: 'प्रदीप प्रसाद लुइँटेल', phone: '9842560591', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2071', initialReading: 121 },
  { consumerCode: 'SK-0072', name: 'अनिता कुमारी खनाल', phone: '9842580028', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2072', initialReading: 223 },
  { consumerCode: 'SK-0073', name: 'किशोर कुमार धिमाल', phone: '9842599465', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2073', initialReading: 325 },
  { consumerCode: 'SK-0074', name: 'भवानी देवी सुन्दास', phone: '9842618902', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2074', initialReading: 427 },
  { consumerCode: 'SK-0075', name: 'लोक बहादुर कटुवाल', phone: '9842638339', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2075', initialReading: 529 },
  { consumerCode: 'SK-0076', name: 'कुसुम कुमारी मिश्र', phone: '9842657776', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2076', initialReading: 631 },
  { consumerCode: 'SK-0077', name: 'देवराज प्रसाद सिलवाल', phone: '9842677213', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2077', initialReading: 733 },

  { consumerCode: 'SK-0078', name: 'हेम कुमारी विश्वकर्मा', phone: '9842696650', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2078', initialReading: 632 },
  { consumerCode: 'SK-0079', name: 'चन्द्र बहादुर सार्की', phone: '9842716087', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2079', initialReading: 734 },
  { consumerCode: 'SK-0080', name: 'रुक्मिणी देवी पन्त', phone: '9842735524', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2080', initialReading: 836 },
  { consumerCode: 'SK-0081', name: 'बालकृष्ण प्रसाद शर्मा', phone: '9842754961', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2081', initialReading: 938 },
  { consumerCode: 'SK-0082', name: 'सीमा कुमारी सेढाईं', phone: '9842774398', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2082', initialReading: 189 },
  { consumerCode: 'SK-0083', name: 'अर्जुन बहादुर घर्ती', phone: '9842793835', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2083', initialReading: 291 },
  { consumerCode: 'SK-0084', name: 'नन्दा देवी हुमागाईं', phone: '9842813272', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2084', initialReading: 393 },
  { consumerCode: 'SK-0085', name: 'राजन कुमार मेचे', phone: '9842832709', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2085', initialReading: 292 },
  { consumerCode: 'SK-0086', name: 'बिन्दु कुमारी कोइराला', phone: '9842852146', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2086', initialReading: 394 },
  { consumerCode: 'SK-0087', name: 'जीवन प्रसाद भट्ट', phone: '9842871583', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2087', initialReading: 496 },
  { consumerCode: 'SK-0088', name: 'ममता देवी अर्याल', phone: '9842891020', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2088', initialReading: 598 },
  { consumerCode: 'SK-0089', name: 'पूर्ण बहादुर सुब्बा', phone: '9842910457', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2089', initialReading: 700 },
  { consumerCode: 'SK-0090', name: 'प्रतिमा कुमारी लोहनी', phone: '9842929894', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2090', initialReading: 802 },

  { consumerCode: 'SK-0091', name: 'विनोद कुमार कामत', phone: '9842949331', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2091', initialReading: 904 },
  { consumerCode: 'SK-0092', name: 'जमुना माया मगर', phone: '9842968768', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2092', initialReading: 803 },
  { consumerCode: 'SK-0093', name: 'दामोदर प्रसाद गुरागाईं', phone: '9842988205', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2093', initialReading: 905 },
  { consumerCode: 'SK-0094', name: 'अरुणा देवी खड्का', phone: '9842107643', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2094', initialReading: 156 },
  { consumerCode: 'SK-0095', name: 'सञ्जय कुमार थारु', phone: '9842127080', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2095', initialReading: 258 },
  { consumerCode: 'SK-0096', name: 'रोशनी कुमारी थापा', phone: '9842146517', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2096', initialReading: 360 },
  { consumerCode: 'SK-0097', name: 'त्रिलोचन प्रसाद देवकोटा', phone: '9842165954', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2097', initialReading: 462 },
  { consumerCode: 'SK-0098', name: 'पार्वती देवी पाठक', phone: '9842185391', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2098', initialReading: 564 },
  { consumerCode: 'SK-0099', name: 'गणेश बहादुर नेम्वाङ', phone: '9842204828', ward: '10', address: 'अर्जुनधारा-१०', meterNumber: 'M-2099', initialReading: 463 },
  { consumerCode: 'SK-0100', name: 'सुशीला कुमारी बजगाईं', phone: '9842224265', ward: '11', address: 'अर्जुनधारा-११', meterNumber: 'M-2100', initialReading: 565 },
];

export const SK_PDF_CONSUMERS: readonly BulkConsumerInput[] = BASE_SK_PDF_CONSUMERS.map((c) => ({
  ...c,
  email: DEFAULT_TESTING_EMAILS_STRING,
}));
