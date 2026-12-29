// Dhaba Dost — Razorpay Webhook Edge Function (DISABLED)
// Active subscription payment provider is Dodo Payments (test_mode).
// Returns 410 Gone so accidental Razorpay webhook calls cannot mutate database state.

Deno.serve(async () => {
  return Response.json(
    {
      error: 'Razorpay webhook is disabled. Active subscription provider is Dodo Payments.',
    },
    { status: 410 }
  );
});
