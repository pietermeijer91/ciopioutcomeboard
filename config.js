// Vul hier de gegevens van het Supabase-project van het CIO Office-bord in (Project Settings > API).
// De anon key is bedoeld om openbaar in de browser te staan; de toegang wordt
// afgeschermd door het wachtwoord (gedeeld account) en de policies in supabase/schema.sql.
// Zolang supabaseUrl leeg is, toont het bord een melding met een link naar de demo (index.html?demo).
window.LACE_CONFIG = {
  supabaseUrl: '',
  supabaseAnonKey: '',
  // Wachtwoord: het bord logt in met dit gedeelde account (aanmaken in Supabase > Authentication > Users).
  // Het accountwachtwoord is het wachtwoord van het bord + passwordSuffix (Supabase eist minimaal 6 tekens).
  boardEmail: '',
  passwordSuffix: ''
};
