/*
 * The Supabase project behind "Konto und Sync".
 *
 * Both values are public by design: the publishable key only allows what Row Level Security permits
 * (supabase/migrations), which is a signed-in user's own rows. The secret / service_role key bypasses
 * those rules and must never appear in this app, in this repository or in any browser.
 */
window.Unisono = window.Unisono || {};
window.Unisono.cloudConfig = {
    url: 'https://bmjqvayuezbabuqzcnwn.supabase.co',
    publishableKey: 'sb_publishable_Fhu-ZmklA7P4Up8c0QX-SQ_4j6bhudx'
};
