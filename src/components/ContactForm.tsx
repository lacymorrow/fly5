import { type ChangeEvent, type FormEvent, useEffect, useReducer, useRef, useState } from 'react';

import {
  FormStyled,
  InputGroup,
  Status,
} from '../styles/components/ContactForm';
import config from '../utils/config';

interface StateType {
  name: string;
  email: string;
  tel: string;
  message: string;
  website: string;
}

const ContactForm = () => {
  const [active, setActive] = useState(false);
  // Dwell time is one of the mail service's bot signals (LAC-9922). Set on mount, not at render,
  // so a server-rendered timestamp never leaks into the measurement.
  const mountedAt = useRef(0);
  useEffect(() => {
    mountedAt.current = Date.now();
  }, []);
  const [status, setStatus] = useState({
    message: '',
    error: false,
  });

  const [state, setState] = useReducer(
    (currentState: StateType, newState: Partial<StateType>) => ({
      ...currentState,
      ...newState,
    }),
    {
      name: '',
      email: '',
      tel: '',
      message: '',
      website: '',
    },
  );

  const handleChange = (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = event.target;
    setState({ [name]: value });

    // setState((prevState) => ({
    //   ...prevState,
    //   [name]: value,
    // }));
  };

  const postForm = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const result = await fetch('/api/send-email', {
      body: JSON.stringify({
        name: state.name,
        email: state.email,
        tel: state.tel,
        message: state.message,
        website: state.website,
        timeOnPageMs: mountedAt.current ? Date.now() - mountedAt.current : 0,
      }),
      headers: {
        'Content-Type': 'application/json',
      },
      method: 'POST',
    })
      .then((response) => {
        // Every answer from our route carries a visitor-safe body, including a 502 when the mail
        // service refused, so read it whatever the status. Only a non-JSON answer is unexpected.
        return response.json().catch(() => {
          throw Error(response.statusText);
        });
      })
      .catch((error) => {
        console.error('[sendmail] Error sending mail: ', error);
        setStatus({
          message: config.errorMessage,
          error: true,
        });
        return null;
      });

    if (!result) return;

    if (result.message) {
      setStatus({
        message: result.message,
        error: false,
      });
    } else if (result.error) {
      setStatus({
        message: result.error,
        error: true,
      });
    }

    setActive(true);

    // Hide status bar after delay
    setTimeout(() => {
      setActive(false);
    }, 5000);
  };
  return (
    <FormStyled onSubmit={(event) => postForm(event)}>
      <Status
        active={active}
        error={status.error}
        className="absolute top-0 left-0 right-0 font-bold text-black bg-white p-4 text-center"
        dangerouslySetInnerHTML={{
          __html: status.message,
        }}
      />
      <InputGroup>
        <label htmlFor="name" className="sr-only">Name</label>
        <input
          type="text"
          id="name"
          name="name"
          placeholder="Name"
          autoComplete="name"
          aria-label="Your name"
          onChange={handleChange}
          required
        />
      </InputGroup>
      <InputGroup>
        <label htmlFor="email" className="sr-only">Email</label>
        <input
          id="email"
          name="email"
          placeholder="Email"
          type="email"
          autoComplete="email"
          aria-label="Your email address"
          onChange={handleChange}
        />
      </InputGroup>
      <InputGroup>
        <label htmlFor="tel" className="sr-only">Phone</label>
        <input
          id="tel"
          name="tel"
          placeholder="Phone"
          type="tel"
          autoComplete="tel"
          aria-label="Your phone number"
          onChange={handleChange}
        />
      </InputGroup>
      <InputGroup>
        <label htmlFor="message" className="sr-only">Message</label>
        <textarea
          id="message"
          name="message"
          placeholder="Tell us what's up"
          rows={4}
          className="w-full"
          aria-label="Your message"
          onChange={handleChange}
        />
      </InputGroup>
      {/* Honeypot (LAC-6012): hidden from people and assistive tech, bots fill it. */}
      <div aria-hidden="true" style={{ position: 'absolute', left: '-10000px' }}>
        <label htmlFor="website">Leave this field empty</label>
        <input
          id="website"
          name="website"
          type="text"
          tabIndex={-1}
          autoComplete="off"
          onChange={handleChange}
        />
      </div>
      <button
        type="submit"
        className="mt-12 py-6 bg-white text-black font-bold text-xl"
      >
        Send
      </button>
    </FormStyled>
  );
};

export default ContactForm;
