# Stake President Management App

A comprehensive stake management application built with Next.js, Supabase, and TypeScript.

## Features

- **My Week**: Each leader's home screen — upcoming meetings, their parts, open assignments, and what is waiting on them
- **Meetings**: Agendas that are edited together live, with reports and calendar read before council meetings
- **Assignments**: One list of assignments across every meeting, carried forward until done
- **Callings**: Calling tracker from recommendation to LCR entry, with a Sunday business sheet for each ward
- **Conferences**: Stake conference programs, planning checklist, and print/Word export
- **Interviews**: Scheduling (who, when, what kind — no notes), who is due, and self-booking
- **Training**: Role-based training and a getting-started tour of the app
- **Communication**: High council Return and Report
- **Email reminders**: Optional daily job that emails agendas and open assignments (see `lib/reminders/config.ts`)

Member-confidential information (welfare, interview notes, membership matters) is deliberately not stored here; it belongs in Church systems.

## Tech Stack

- **Frontend**: Next.js 14+ (App Router) with React Server Components
- **Backend**: Next.js API Routes + Supabase
- **Database**: Supabase PostgreSQL with Row Level Security
- **Auth**: Supabase Auth with role-based access. Email-code reset and sign-in need the dashboard settings in `AUTH_EMAIL_SETUP.md`.
- **Storage**: Supabase Storage for documents
- **UI**: Tailwind CSS with shadcn/ui components

## Getting Started

### Prerequisites

- Node.js 18+ and npm
- A Supabase account and project

### Installation

1. Clone the repository
2. Install dependencies:
   ```bash
   npm install
   ```

3. Set up environment variables:
   ```bash
   cp .env.local.example .env.local
   ```
   Then fill in your Supabase credentials:
   - `NEXT_PUBLIC_SUPABASE_URL`: Your Supabase project URL
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`: Your Supabase anon key
   - `SUPABASE_SERVICE_ROLE_KEY`: Your Supabase service role key
   - `ENCRYPTION_KEY`: A 32-character encryption key for sensitive data

4. Set up the database:
   ```bash
   # Run migrations (after setting up Supabase CLI)
   supabase db push
   ```

5. Run the development server:
   ```bash
   npm run dev
   ```

6. Open [http://localhost:3000](http://localhost:3000) in your browser

## Project Structure

```
stake-app/
├── app/                    # Next.js App Router
│   ├── (auth)/            # Authentication pages
│   ├── (dashboard)/       # Dashboard and modules
│   └── api/               # API routes
├── lib/                    # Utility libraries
│   ├── supabase/          # Supabase clients
│   ├── modules/           # Module business logic
│   └── utils/             # Utility functions
├── components/            # React components
│   ├── modules/           # Module-specific components
│   └── ui/                # Reusable UI components
├── supabase/              # Supabase configuration
│   └── migrations/        # Database migrations
└── types/                 # TypeScript type definitions
```

## Security

- Row Level Security (RLS) policies protect all data
- Member-confidential information (welfare, interview notes) is not stored in the app
- Role-based access control
- Audit logging for all data modifications

## License

Private - For internal use only


