require('dotenv').config();
const express = require('express');
const fs = require('fs');
const path = require('path');
const { Client, GatewayIntentBits, REST, Routes, SlashCommandBuilder } = require('discord.js');
const crypto = require('crypto');
const http = require('http');

const app = express();
app.use(express.json());
app.use(express.static('public'));

// 상품권 데이터 저장 파일 경로
const DB_FILE = path.join(__dirname, 'vouchers.json');

// 데이터 읽기 함수
function readDB() {
  if (!fs.existsSync(DB_FILE)) {
    fs.writeFileSync(DB_FILE, JSON.stringify([]));
  }
  const data = fs.readFileSync(DB_FILE, 'utf8');
  try {
    return JSON.parse(data);
  } catch (e) {
    return [];
  }
}

// 데이터 저장 함수
function writeDB(data) {
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
}

// 랜덤 상품권 코드 생성
function generateCode() {
  const part1 = crypto.randomBytes(2).toString('hex').toUpperCase();
  const part2 = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `GIFT-${part1}-${part2}`;
}

// 웹 관리자 API: 상품권 발급
app.post('/api/issue', (req, res) => {
  const { adminKey, amount } = req.body;
  if (adminKey !== process.env.ADMIN_PASSWORD) {
    return res.status(403).json({ error: '관리자 비밀번호가 틀렸습니다.' });
  }

  const vouchers = readDB();
  const code = generateCode();
  const newVoucher = {
    code,
    amount: Number(amount),
    isUsed: false,
    usedBy: null,
    createdAt: Date.now()
  };

  vouchers.push(newVoucher);
  writeDB(vouchers);

  res.json({ success: true, voucher: newVoucher });
});

// 웹 관리자 API: 상품권 목록 조회
app.get('/api/vouchers', (req, res) => {
  const { adminKey } = req.query;
  if (adminKey !== process.env.ADMIN_PASSWORD) {
    return res.status(403).json({ error: '권한이 없습니다.' });
  }
  const vouchers = readDB();
  vouchers.sort((a, b) => b.createdAt - a.createdAt);
  res.json(vouchers);
});

// 디스코드 봇 설정
const client = new Client({ intents: [GatewayIntentBits.Guilds] });

const commands = [
  new SlashCommandBuilder()
    .setName('발급')
    .setDescription('[관리자 전용] 새로운 상품권을 발급합니다.')
    .addIntegerOption(opt => opt.setName('금액').setDescription('상품권 금액').setRequired(true)),
  new SlashCommandBuilder()
    .setName('사용')
    .setDescription('상품권 코드를 입력하여 사용합니다.')
    .addStringOption(opt => opt.setName('코드').setDescription('상품권 코드 입력').setRequired(true))
].map(cmd => cmd.toJSON());

client.once('ready', async () => {
  console.log(`디스코드 봇 로그인 완료: ${client.user.tag}`);
  const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);
  await rest.put(Routes.applicationCommands(client.user.id), { body: commands });
});

client.on('interactionCreate', async interaction => {
  if (!interaction.isChatInputCommand()) return;

  // 디스코드 명령어: /발급
  if (interaction.commandName === '발급') {
    if (interaction.user.id !== process.env.ADMIN_DISCORD_ID) {
      return interaction.reply({ content: '관리자만 사용할 수 있는 명령어입니다.', ephemeral: true });
    }
    const amount = interaction.options.getInteger('금액');
    const vouchers = readDB();
    const code = generateCode();
    
    const newVoucher = {
      code,
      amount,
      isUsed: false,
      usedBy: null,
      createdAt: Date.now()
    };

    vouchers.push(newVoucher);
    writeDB(vouchers);

    return interaction.reply({ content: `✅ **상품권 발급 완료**\n코드: \`${code}\`\n금액: ${amount.toLocaleString()}원`, ephemeral: true });
  }

  // 디스코드 명령어: /사용
  if (interaction.commandName === '사용') {
    const code = interaction.options.getString('코드').trim().toUpperCase();
    const vouchers = readDB();
    const voucher = vouchers.find(v => v.code === code);

    if (!voucher) {
      return interaction.reply({ content: '❌ 존재하지 않는 상품권 코드입니다.', ephemeral: true });
    }
    if (voucher.isUsed) {
      return interaction.reply({ content: `⚠️ 이미 사용된 상품권입니다. (사용자: ${voucher.usedBy})`, ephemeral: true });
    }

    voucher.isUsed = true;
    voucher.usedBy = `${interaction.user.tag} (${interaction.user.id})`;
    writeDB(vouchers);

    return interaction.reply({ content: `🎉 **상품권 사용 완료!**\n코드: \`${code}\`\n금액: **${voucher.amount.toLocaleString()}원**이 정상 처리되었습니다.` });
  }
});

client.login(process.env.DISCORD_TOKEN);

// 웹 서버 실행
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`웹 서버 실행 중: 포트 ${PORT}`));

// 14분마다 자기 자신 핑 (무료 서버 수면 방지)
setInterval(() => {
  const renderUrl = process.env.RENDER_EXTERNAL_URL; 
  if (renderUrl) {
    http.get(renderUrl, (res) => {
      console.log(`Keep-alive ping status: ${res.statusCode}`);
    }).on('error', (err) => {
      console.error(`Keep-alive error: ${err.message}`);
    });
  }
}, 14 * 60 * 1000);
