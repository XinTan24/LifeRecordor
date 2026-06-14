// LifeRecordor — 城市数据
const CITIES_DATA = [
  {
    id: 'beijing',
    name: '北京',
    englishName: 'Beijing',
    lat: 39.9042,
    lng: 116.4074,
    country: '中国',
    description: '千年古都，历史与现代的交汇',
    coverColor: '#FF6B6B',
    memoriesCount: 5,
    lastVisit: '2023-10-01',
    visits: [
      {
        id: 'bj-2023-10',
        title: '国庆节之旅',
        date: '2023-10-01',
        duration: '7天',
        tags: ['古迹', '美食', '文化'],
        route: [
          { lat: 39.9042, lng: 116.4074, name: '天安门广场' },
          { lat: 39.9163, lng: 116.3972, name: '故宫博物院' },
          { lat: 39.9163, lng: 116.4291, name: '景山公园' },
          { lat: 40.4319, lng: 116.5704, name: '八达岭长城' }
        ],
        expenses: {
          total: 3500,
          breakdown: { '交通': 800, '住宿': 1200, '餐饮': 600, '门票': 400, '购物': 500 }
        },
        photos: 42,
        videos: 3,
        photoSeeds: [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120]
      }
    ]
  },
  {
    id: 'shanghai',
    name: '上海',
    englishName: 'Shanghai',
    lat: 31.2304,
    lng: 121.4737,
    country: '中国',
    description: '东方明珠，现代都市的璀璨光芒',
    coverColor: '#4ECDC4',
    memoriesCount: 8,
    lastVisit: '2024-03-15',
    visits: [
      {
        id: 'sh-2024-03',
        title: '春日上海行',
        date: '2024-03-15',
        duration: '4天',
        tags: ['都市', '美食', '购物'],
        route: [
          { lat: 31.2394, lng: 121.4994, name: '外滩' },
          { lat: 31.2418, lng: 121.5063, name: '东方明珠塔' },
          { lat: 31.2204, lng: 121.4475, name: '豫园' },
          { lat: 31.1456, lng: 121.3997, name: '迪士尼乐园' }
        ],
        expenses: {
          total: 4200,
          breakdown: { '交通': 600, '住宿': 1600, '餐饮': 800, '门票': 600, '购物': 600 }
        },
        photos: 68,
        videos: 5,
        photoSeeds: [15, 25, 35, 45, 55, 65, 75, 85, 95, 105, 115, 125]
      }
    ]
  },
  {
    id: 'chengdu',
    name: '成都',
    englishName: 'Chengdu',
    lat: 30.5728,
    lng: 104.0668,
    country: '中国',
    description: '天府之国，悠闲慢生活的天堂',
    coverColor: '#45B7D1',
    memoriesCount: 3,
    lastVisit: '2024-02-10',
    visits: [
      {
        id: 'cd-2024-02',
        title: '熊猫与美食之旅',
        date: '2024-02-10',
        duration: '5天',
        tags: ['美食', '熊猫', '古镇'],
        route: [
          { lat: 30.7367, lng: 103.9358, name: '大熊猫繁育研究基地' },
          { lat: 30.6566, lng: 104.0657, name: '宽窄巷子' },
          { lat: 30.9977, lng: 103.5670, name: '都江堰' },
          { lat: 30.4127, lng: 103.4684, name: '青城山' }
        ],
        expenses: {
          total: 2800,
          breakdown: { '交通': 900, '住宿': 900, '餐饮': 700, '门票': 200, '购物': 100 }
        },
        photos: 35,
        videos: 2,
        photoSeeds: [11, 22, 33, 44, 55, 66, 77, 88, 99, 111, 122, 133]
      }
    ]
  },
  {
    id: 'guilin',
    name: '桂林',
    englishName: 'Guilin',
    lat: 25.2736,
    lng: 110.2907,
    country: '中国',
    description: '桂林山水甲天下，如诗如画的仙境',
    coverColor: '#96CEB4',
    memoriesCount: 6,
    lastVisit: '2023-08-20',
    visits: [
      {
        id: 'gl-2023-08',
        title: '漓江山水之旅',
        date: '2023-08-20',
        duration: '6天',
        tags: ['山水', '漓江', '古镇'],
        route: [
          { lat: 25.2736, lng: 110.2907, name: '象鼻山' },
          { lat: 25.0435, lng: 110.3773, name: '阳朔西街' },
          { lat: 24.9244, lng: 110.4812, name: '十里画廊' },
          { lat: 25.0200, lng: 110.5024, name: '兴坪古镇' }
        ],
        expenses: {
          total: 3200,
          breakdown: { '交通': 700, '住宿': 1100, '餐饮': 600, '门票': 500, '购物': 300 }
        },
        photos: 88,
        videos: 6,
        photoSeeds: [16, 26, 36, 46, 56, 66, 76, 86, 96, 106, 116, 126]
      }
    ]
  },
  {
    id: 'lijiang',
    name: '丽江',
    englishName: 'Lijiang',
    lat: 26.8721,
    lng: 100.2294,
    country: '中国',
    description: '古城丽江，玉龙雪山的神秘魅力',
    coverColor: '#FFEAA7',
    memoriesCount: 4,
    lastVisit: '2022-07-15',
    visits: [
      {
        id: 'lj-2022-07',
        title: '雪山古城探秘',
        date: '2022-07-15',
        duration: '5天',
        tags: ['古城', '雪山', '民俗'],
        route: [
          { lat: 26.8721, lng: 100.2294, name: '丽江古城' },
          { lat: 27.0866, lng: 100.2243, name: '玉龙雪山' },
          { lat: 26.9897, lng: 100.2538, name: '束河古镇' },
          { lat: 26.7562, lng: 100.2484, name: '白沙古镇' }
        ],
        expenses: {
          total: 3800,
          breakdown: { '交通': 1200, '住宿': 1000, '餐饮': 700, '门票': 600, '购物': 300 }
        },
        photos: 52,
        videos: 4,
        photoSeeds: [17, 27, 37, 47, 57, 67, 77, 87, 97, 107, 117, 127]
      }
    ]
  },
  {
    id: 'xiamen',
    name: '厦门',
    englishName: 'Xiamen',
    lat: 24.4798,
    lng: 118.0894,
    country: '中国',
    description: '鼓浪屿的音乐与海浪，文艺小清新',
    coverColor: '#DDA0DD',
    memoriesCount: 7,
    lastVisit: '2024-01-05',
    visits: [
      {
        id: 'xm-2024-01',
        title: '元旦鼓浪屿之行',
        date: '2024-01-05',
        duration: '4天',
        tags: ['海岛', '美食', '文艺'],
        route: [
          { lat: 24.4485, lng: 118.0638, name: '鼓浪屿' },
          { lat: 24.4462, lng: 118.0925, name: '南普陀寺' },
          { lat: 24.4453, lng: 118.0953, name: '厦门大学' },
          { lat: 24.5053, lng: 118.1027, name: '曾厝垵' }
        ],
        expenses: {
          total: 2600,
          breakdown: { '交通': 500, '住宿': 1000, '餐饮': 700, '门票': 100, '购物': 300 }
        },
        photos: 75,
        videos: 5,
        photoSeeds: [18, 28, 38, 48, 58, 68, 78, 88, 98, 108, 118, 128]
      }
    ]
  },
  {
    id: 'sanya',
    name: '三亚',
    englishName: 'Sanya',
    lat: 18.2528,
    lng: 109.5119,
    country: '中国',
    description: '碧海蓝天，椰风海韵的热带天堂',
    coverColor: '#87CEEB',
    memoriesCount: 9,
    lastVisit: '2024-03-20',
    visits: [
      {
        id: 'sy-2024-03',
        title: '春日阳光海滩',
        date: '2024-03-20',
        duration: '7天',
        tags: ['海滩', '度假', '潜水'],
        route: [
          { lat: 18.3097, lng: 109.7678, name: '亚龙湾' },
          { lat: 18.2337, lng: 109.5022, name: '三亚湾' },
          { lat: 18.2267, lng: 109.7284, name: '大东海' },
          { lat: 18.3673, lng: 109.7459, name: '南湾猴岛' }
        ],
        expenses: {
          total: 6500,
          breakdown: { '交通': 1500, '住宿': 2800, '餐饮': 1000, '门票': 400, '购物': 800 }
        },
        photos: 110,
        videos: 8,
        photoSeeds: [19, 29, 39, 49, 59, 69, 79, 89, 99, 109, 119, 129]
      }
    ]
  },
  {
    id: 'zhangjiajie',
    name: '张家界',
    englishName: 'Zhangjiajie',
    lat: 29.1248,
    lng: 110.4791,
    country: '中国',
    description: '奇峰异石，阿凡达取景地的震撼秘境',
    coverColor: '#98D8C8',
    memoriesCount: 2,
    lastVisit: '2023-11-01',
    visits: [
      {
        id: 'zjj-2023-11',
        title: '奇峰秘境探险',
        date: '2023-11-01',
        duration: '4天',
        tags: ['奇峰', '玻璃桥', '自然'],
        route: [
          { lat: 29.3490, lng: 110.5316, name: '天门山' },
          { lat: 29.3174, lng: 110.4375, name: '武陵源核心景区' },
          { lat: 29.3344, lng: 110.4500, name: '黄石寨' },
          { lat: 29.3489, lng: 110.5318, name: '玻璃栈道' }
        ],
        expenses: {
          total: 3000,
          breakdown: { '交通': 800, '住宿': 900, '餐饮': 600, '门票': 500, '购物': 200 }
        },
        photos: 60,
        videos: 4,
        photoSeeds: [21, 31, 41, 51, 61, 71, 81, 91, 101, 111, 121, 131]
      }
    ]
  }
];
